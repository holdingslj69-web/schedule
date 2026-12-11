-- =====================================================================
-- Schedule — v18 : relevés d'heures hebdomadaires signés (ré-exécutable, après v17)
-- Convention HCR et Code du travail (D3171-8) : chaque semaine, récapitulatif des heures réellement
-- effectuées, émargé par le salarié et par l'employeur, tenu à la disposition de l'inspection du travail.
-- Ici : relevé calculé à partir de la pointeuse, signé électroniquement par le salarié
-- (signature électronique simple, art. 1366 et 1367 du Code civil : compte personnel + code pointeuse,
-- contenu scellé par une empreinte SHA-256), contresigné par l'employeur, jamais modifiable ni supprimable.
-- Chaque lundi matin (8 h, heure de Paris), le relevé de la semaine précédente part à chaque salarié
-- (notification avec lien direct). Un relevé imprimé peut toujours être signé à la main à la place.
-- =====================================================================

create table if not exists public.releves (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  employee_id uuid references public.employees(id) on delete set null,   -- le relevé reste (nom dans le contenu)
  semaine date not null check (extract(isodow from semaine) = 1),
  version int not null default 1,
  contenu jsonb not null,
  empreinte text not null,                         -- SHA-256 du contenu : preuve que rien n'a changé
  statut text not null default 'a_signer' check (statut in ('a_signer', 'signe', 'conteste', 'remplace')),
  cree_le timestamptz not null default now(),
  envoye_le timestamptz,
  signe_le timestamptz,
  signe_par uuid,
  signature jsonb not null default '{}'::jsonb,
  commentaire text not null default '' check (char_length(commentaire) <= 1000),
  contresigne_le timestamptz,
  contresigne_par uuid,
  contresigne_nom text not null default '' check (char_length(contresigne_nom) <= 120),
  unique (owner_id, employee_id, semaine, version)
);
create index if not exists releves_semaine on public.releves (owner_id, semaine);
create index if not exists releves_employe on public.releves (employee_id, semaine desc);

alter table public.releves enable row level security;
revoke all on public.releves from anon, authenticated;
grant select on public.releves to authenticated;               -- lecture seulement : tout passe par les fonctions
drop policy if exists releves_lire on public.releves;
create policy releves_lire on public.releves for select to authenticated
  using (owner_id = public.mon_etablissement() and (public.peut_gerer() or employee_id = public.mon_employe_id()));

-- Un relevé signé ou contesté est scellé : ni modification du contenu, ni suppression
create or replace function public.releves_proteger() returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' then raise exception 'Un relevé d''heures ne se supprime pas (à conserver).'; end if;
  if old.statut in ('signe', 'conteste', 'remplace') and (new.contenu is distinct from old.contenu or new.empreinte is distinct from old.empreinte
      or new.signe_le is distinct from old.signe_le or new.signature is distinct from old.signature or new.commentaire is distinct from old.commentaire) then
    raise exception 'Relevé déjà signé : il ne peut plus être modifié.';
  end if;
  return new;
end $$;
drop trigger if exists releves_proteger on public.releves;
create trigger releves_proteger before update or delete on public.releves for each row execute function public.releves_proteger();

-- ------------------------------------------------------------ Calcul d'un relevé (pointeuse, planning, absences)
create or replace function public.releve_contenu(p_owner uuid, p_emp uuid, p_semaine date) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare e employees; j jsonb;
begin
  select * into e from employees where id = p_emp and owner_id = p_owner;
  if e.id is null then return null; end if;
  select jsonb_agg(x order by x->>'jour') into j from (
    select jsonb_build_object(
      'jour', d::date,
      'prevu', coalesce((select sum(greatest(0, (extract(epoch from (s.end_time - s.start_time + case when s.end_time <= s.start_time then interval '24 hours' else interval '0' end)) / 60)::int - s.break_minutes))
                         from shifts s where s.employee_id = e.id and s.day = d::date), 0),
      'reel', coalesce((select sum(greatest(0, round(extract(epoch from (p.end_at - p.start_at)) / 60)::int - p.pause))
                        from pointages p where p.employee_id = e.id and p.day = d::date and p.end_at is not null), 0),
      'pointages', coalesce((select jsonb_agg(jsonb_build_object('debut', to_char(p.start_at at time zone 'Europe/Paris', 'HH24:MI'),
                              'fin', case when p.end_at is null then null else to_char(p.end_at at time zone 'Europe/Paris', 'HH24:MI') end,
                              'pause', p.pause, 'corrige', p.modifie_par_gerant) order by p.start_at)
                            from pointages p where p.employee_id = e.id and p.day = d::date), '[]'::jsonb),
      'absence', (select string_agg(distinct public.libelle_demande(r.type), ', ') from requests r
                  where r.employee_id = e.id and r.status = 'acceptee' and d::date between r.date_from and r.date_to)) as x
    from generate_series(p_semaine::timestamp, (p_semaine + 6)::timestamp, interval '1 day') d) t;
  return jsonb_build_object('salarie', trim(e.first_name || ' ' || coalesce(e.last_name, '')), 'poste', coalesce(e.role, ''),
    'semaine', p_semaine, 'jours', j,
    'total_prevu', (select coalesce(sum((x->>'prevu')::int), 0) from jsonb_array_elements(j) x),
    'total_reel', (select coalesce(sum((x->>'reel')::int), 0) from jsonb_array_elements(j) x),
    'en_cours', exists (select 1 from jsonb_array_elements(j) x, jsonb_array_elements(x->'pointages') p where p->>'fin' is null));
end $$;

create or replace function public.releve_empreinte(c jsonb) returns text language sql immutable as $$
  select encode(sha256(convert_to(c::text, 'UTF8')), 'hex');
$$;

-- Crée ou met à jour le relevé d'un salarié pour une semaine (jamais un relevé signé : on fait une nouvelle version)
create or replace function public.releve_preparer(p_owner uuid, p_emp uuid, p_semaine date) returns uuid
language plpgsql security definer set search_path = public as $$
declare c jsonb := public.releve_contenu(p_owner, p_emp, p_semaine); h text; r releves;
begin
  if c is null then return null; end if;
  if (c->>'total_prevu')::int = 0 and (c->>'total_reel')::int = 0 and not exists (select 1 from jsonb_array_elements(c->'jours') x where jsonb_array_length(x->'pointages') > 0)
    then return null; end if;                                        -- semaine sans travail : pas de relevé
  h := public.releve_empreinte(c);
  select * into r from releves where owner_id = p_owner and employee_id = p_emp and semaine = p_semaine order by version desc limit 1;
  if r.id is null then
    insert into releves (owner_id, employee_id, semaine, contenu, empreinte) values (p_owner, p_emp, p_semaine, c, h) returning id into r.id;
  elsif r.empreinte <> h then
    if r.statut = 'a_signer' then
      update releves set contenu = c, empreinte = h, envoye_le = null where id = r.id;
    else  -- déjà signé ou contesté, puis heures corrigées : l'ancien reste en archive, une nouvelle version est à signer
      update releves set statut = 'remplace' where id = r.id;
      insert into releves (owner_id, employee_id, semaine, version, contenu, empreinte) values (p_owner, p_emp, p_semaine, r.version + 1, c, h) returning id into r.id;
    end if;
  end if;
  return r.id;
end $$;

-- Envoie à chaque salarié (qui a un compte) son relevé à signer : notification avec lien direct
create or replace function public.releves_envoyer_owner(p_owner uuid, p_semaine date) returns int
language plpgsql security definer set search_path = public as $$
declare e employees; rid uuid; r releves; n int := 0;
begin
  for e in select * from employees where owner_id = p_owner and (active or exists (select 1 from pointages p where p.employee_id = employees.id and p.day between p_semaine and p_semaine + 6)) loop
    rid := public.releve_preparer(p_owner, e.id, p_semaine);
    if rid is null then continue; end if;
    select * into r from releves where id = rid;
    if r.statut = 'a_signer' and r.envoye_le is null and e.user_id is not null and e.active then
      insert into alertes_equipe (owner_id, user_id, type, employee_id, titre, corps, vue, cle)
      values (p_owner, e.user_id, 'releve', e.id, '✍️ Relevé d''heures à signer',
        left(format('Semaine du %s : %s h %s pointées. Touche pour vérifier et signer.', to_char(p_semaine, 'DD/MM'),
          ((r.contenu->>'total_reel')::int / 60), lpad(((r.contenu->>'total_reel')::int % 60)::text, 2, '0')), 300),
        'releves', left('releve-' || r.id || '-' || left(r.empreinte, 12), 200))
      on conflict (user_id, cle) do nothing;
      update releves set envoye_le = now() where id = r.id;
      n := n + 1;
    end if;
  end loop;
  if n > 0 then perform public.alertes_pousser(); end if;
  return n;
end $$;
revoke all on function public.releve_contenu(uuid, uuid, date), public.releve_preparer(uuid, uuid, date), public.releves_envoyer_owner(uuid, date) from public, anon, authenticated;

-- Chaque lundi à partir de 8 h (heure de Paris) : relevés de la semaine précédente pour tous les établissements
create table if not exists public.releves_envois (owner_id uuid not null, semaine date not null, envoye_le timestamptz not null default now(), primary key (owner_id, semaine));
alter table public.releves_envois enable row level security;
revoke all on public.releves_envois from anon, authenticated;
create or replace function public.releves_lundi() returns void
language plpgsql security definer set search_path = public as $$
declare loc timestamp := now() at time zone 'Europe/Paris'; sem date; o uuid;
begin
  if extract(isodow from loc) <> 1 or extract(hour from loc) < 8 then return; end if;
  sem := (date_trunc('week', loc)::date) - 7;
  for o in select distinct owner_id from employees where active loop
    continue when exists (select 1 from releves_envois where owner_id = o and semaine = sem);
    begin
      perform public.releves_envoyer_owner(o, sem);
      insert into releves_envois (owner_id, semaine) values (o, sem) on conflict do nothing;
    exception when others then null;   -- un établissement en erreur n'empêche pas les autres
    end;
  end loop;
end $$;
revoke all on function public.releves_lundi() from public, anon, authenticated;
do $$ begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule('schedule-releves') where exists (select 1 from cron.job where jobname = 'schedule-releves');
    perform cron.schedule('schedule-releves', '*/15 * * * 1', 'select public.releves_lundi()');
  end if;
end $$;

-- ------------------------------------------------------------ Côté gérant et managers
-- Relevés d'une semaine, calculés en direct (se remplissent au fil des pointages) avec l'état de signature
create or replace function public.releves_semaine(p_semaine date) returns json
language plpgsql security definer set search_path = public as $$
declare o uuid := public.mon_etablissement();
begin
  if o is null or not public.peut_gerer() then raise exception 'Réservé aux responsables.'; end if;
  if extract(isodow from p_semaine) <> 1 then raise exception 'La semaine doit commencer un lundi.'; end if;
  return coalesce((select json_agg(x order by x->>'nom') from (
    select json_build_object('employee_id', e.id, 'nom', trim(e.first_name || ' ' || coalesce(e.last_name, '')), 'compte', e.user_id is not null,
      'direct', public.releve_contenu(o, e.id, p_semaine),
      'releve', (select json_build_object('id', r.id, 'version', r.version, 'statut', r.statut, 'empreinte', r.empreinte, 'contenu', r.contenu,
                   'envoye_le', r.envoye_le, 'signe_le', r.signe_le, 'commentaire', r.commentaire, 'contresigne_le', r.contresigne_le,
                   'contresigne_nom', r.contresigne_nom, 'signature', r.signature)
                 from releves r where r.owner_id = o and r.employee_id = e.id and r.semaine = p_semaine order by r.version desc limit 1),
      'versions', (select count(*) from releves r where r.owner_id = o and r.employee_id = e.id and r.semaine = p_semaine)) x
    from employees e
    where e.owner_id = o and (e.active or exists (select 1 from pointages p where p.employee_id = e.id and p.day between p_semaine and p_semaine + 6))) t
    where ((x->'direct'->>'total_prevu')::int > 0 or (x->'direct'->>'total_reel')::int > 0 or x->'releve' is not null)), '[]'::json);
end $$;

-- Envoyer maintenant pour signature (sans attendre lundi)
create or replace function public.releves_envoyer(p_semaine date) returns int
language plpgsql security definer set search_path = public as $$
declare o uuid := public.mon_etablissement();
begin
  if o is null or not public.peut_gerer() then raise exception 'Réservé aux responsables.'; end if;
  if extract(isodow from p_semaine) <> 1 then raise exception 'La semaine doit commencer un lundi.'; end if;
  if p_semaine > current_date then raise exception 'Cette semaine n''a pas encore commencé.'; end if;
  return public.releves_envoyer_owner(o, p_semaine);
end $$;

-- Émargement de l'employeur (après la signature ou la contestation du salarié)
create or replace function public.releve_contresigner(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare o uuid := public.mon_etablissement(); r releves; nom text;
begin
  if o is null or not public.peut_gerer() then raise exception 'Réservé aux responsables.'; end if;
  select * into r from releves where id = p_id and owner_id = o;
  if r.id is null then raise exception 'Relevé introuvable.'; end if;
  if r.statut not in ('signe', 'conteste') then raise exception 'Le salarié doit d''abord signer (ou contester) son relevé.'; end if;
  if r.employee_id = public.mon_employe_id() then raise exception 'Tu ne peux pas contresigner ton propre relevé.'; end if;
  if r.contresigne_le is not null then return; end if;
  select coalesce(nullif(trim(e.first_name || ' ' || coalesce(e.last_name, '')), ''), 'Gérant') into nom from employees e where e.id = public.mon_employe_id();
  update releves set contresigne_le = now(), contresigne_par = auth.uid(), contresigne_nom = coalesce(nom, 'Gérant') where id = r.id;
end $$;
revoke all on function public.releves_semaine(date), public.releves_envoyer(date), public.releve_contresigner(uuid) from public, anon;
grant execute on function public.releves_semaine(date), public.releves_envoyer(date), public.releve_contresigner(uuid) to authenticated;

-- ------------------------------------------------------------ Côté salarié : ses relevés et la signature
create or replace function public.mes_releves() returns json
language sql stable security definer set search_path = public as $$
  select coalesce(json_agg(json_build_object('id', r.id, 'semaine', r.semaine, 'version', r.version, 'statut', r.statut, 'contenu', r.contenu,
      'empreinte', r.empreinte, 'signe_le', r.signe_le, 'commentaire', r.commentaire, 'contresigne_le', r.contresigne_le, 'contresigne_nom', r.contresigne_nom)
      order by r.semaine desc, r.version desc), '[]'::json)
  from releves r where r.employee_id = public.mon_employe_id() and r.employee_id is not null and r.semaine > current_date - 400;
$$;

-- Signature électronique : compte personnel + code pointeuse + accord explicite, sur le contenu affiché (empreinte)
create or replace function public.releve_signer(p_id uuid, p_accord boolean, p_empreinte text, p_pin text, p_commentaire text default '', p_appareil text default '')
returns json language plpgsql security definer set search_path = public, extensions as $$
declare r releves; e employees; c jsonb; h text;
begin
  select * into r from releves where id = p_id;
  if r.id is null or r.employee_id is distinct from public.mon_employe_id() then raise exception 'Relevé introuvable.'; end if;
  if r.statut <> 'a_signer' then raise exception 'Ce relevé est déjà signé.'; end if;
  select * into e from employees where id = r.employee_id;
  if e.pin_hash is null then raise exception 'Crée d''abord ton code pointeuse (onglet Compte) : il sert aussi à signer.'; end if;
  if e.pin_bloque_jusqu is not null and e.pin_bloque_jusqu > now() then raise exception 'Trop de codes faux : réessaie dans quelques minutes.'; end if;
  if crypt(coalesce(p_pin, ''), e.pin_hash) <> e.pin_hash then
    update employees set pin_bloque_jusqu = case when pin_tries + 1 >= 5 then now() + interval '15 minutes' else null end,
      pin_tries = case when pin_tries + 1 >= 5 then 0 else pin_tries + 1 end where id = e.id;
    raise exception 'Code pointeuse incorrect.';
  end if;
  update employees set pin_tries = 0, pin_bloque_jusqu = null where id = e.id;
  -- Les heures ont-elles changé depuis l'affichage ? On met à jour et on fait relire.
  c := public.releve_contenu(r.owner_id, r.employee_id, r.semaine); h := public.releve_empreinte(c);
  if h <> r.empreinte then
    update releves set contenu = c, empreinte = h where id = r.id;
    raise exception 'Tes heures viennent d''être mises à jour : relis le relevé puis signe à nouveau.';
  end if;
  if p_empreinte is distinct from r.empreinte then raise exception 'Le relevé a changé : recharge la page, relis-le puis signe.'; end if;
  if not p_accord and char_length(trim(coalesce(p_commentaire, ''))) < 3 then raise exception 'Explique ce qui ne va pas (quel jour, quelles heures).'; end if;
  update releves set statut = case when p_accord then 'signe' else 'conteste' end, signe_le = now(), signe_par = auth.uid(),
    commentaire = left(trim(coalesce(p_commentaire, '')), 1000),
    signature = jsonb_build_object('methode', 'Signature électronique simple : compte Schedule personnel + code pointeuse personnel',
      'declaration', case when p_accord then 'Je certifie que ce relevé correspond aux heures que j''ai réellement effectuées.'
                          else 'Je conteste ce relevé.' end,
      'empreinte', r.empreinte, 'appareil', left(coalesce(p_appareil, ''), 160), 'compte', auth.uid())
  where id = r.id;
  if not p_accord then
    perform public.alerte(r.owner_id, 'releve_conteste', r.employee_id, '⚠️ Relevé d''heures contesté',
      left(format('%s conteste son relevé de la semaine du %s : %s', e.first_name, to_char(r.semaine, 'DD/MM'), trim(p_commentaire)), 300),
      'heures', 'releve-conteste-' || r.id);
  end if;
  return json_build_object('statut', case when p_accord then 'signe' else 'conteste' end, 'signe_le', now());
end $$;
revoke all on function public.mes_releves(), public.releve_signer(uuid, boolean, text, text, text, text) from public, anon;
grant execute on function public.mes_releves(), public.releve_signer(uuid, boolean, text, text, text, text) to authenticated;

-- ------------------------------------------------------------ Notifications pour les salariés (relevés à signer)
-- Chacun peut activer les notifications sur son téléphone (avant : responsables seulement)
create or replace function public.push_abonner(p_endpoint text, p_p256dh text, p_auth text, p_appareil text default '') returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or public.mon_etablissement() is null then raise exception 'Accès refusé.'; end if;
  if p_endpoint !~ '^https://' or char_length(p_endpoint) > 1000 or coalesce(p_p256dh, '') = '' or coalesce(p_auth, '') = '' then
    raise exception 'Abonnement aux notifications invalide.';
  end if;
  delete from push_abonnements where endpoint = p_endpoint;
  insert into push_abonnements (user_id, endpoint, p256dh, auth, appareil)
  values (auth.uid(), p_endpoint, left(p_p256dh, 200), left(p_auth, 100), left(coalesce(p_appareil, ''), 120));
end $$;
-- Clé publique des notifications, lue par la base (pas d'appel à la fonction serveur depuis le site)
create or replace function public.push_cle() returns text
language sql stable security definer set search_path = public as $$
  select vapid_public from alertes_systeme where id = 1 and auth.uid() is not null;
$$;
revoke all on function public.push_cle() from public, anon;
grant execute on function public.push_cle() to authenticated;

-- Un salarié lit (et marque lues) ses propres notifications de relevé
drop policy if exists alertes_lecture_salarie on public.alertes_equipe;
create policy alertes_lecture_salarie on public.alertes_equipe for select to authenticated using (user_id = auth.uid() and type = 'releve');
drop policy if exists alertes_lues_salarie on public.alertes_equipe;
create policy alertes_lues_salarie on public.alertes_equipe for update to authenticated using (user_id = auth.uid() and type = 'releve') with check (user_id = auth.uid());

select 'Schedule v18 installé (relevés d''heures signés)' as resultat;
