-- Schedule v15 : alertes et notifications pour le gérant, les managers et les administrateurs.
-- Table « alertes_equipe » : ne touche pas une éventuelle table « alertes » d'une autre appli du même projet.
-- Chaque responsable choisit ses alertes (Réglages → Alertes et notifications) et peut les recevoir
-- sur son téléphone (notifications de l'appli installée). Ré-exécutable sans risque.
--
-- À faire une fois : déployer la fonction serveur supabase/functions/notifier (Verify JWT désactivé).

create extension if not exists pg_net;    -- appel de la fonction d'envoi (gratuit, inclus dans Supabase)
create extension if not exists pg_cron;   -- vérifications toutes les 5 minutes (gratuit, inclus dans Supabase)

-- ------------------------------------------------------------ Seuil de retard (réglage de l'établissement)
alter table public.reglages add column if not exists seuil_retard int not null default 15;
alter table public.reglages drop constraint if exists reglages_seuil_retard;
alter table public.reglages add constraint reglages_seuil_retard check (seuil_retard between 5 and 120);

create or replace function public.seuil_retard(p_owner uuid) returns int
language sql stable security definer set search_path = public as $$
  select coalesce((select seuil_retard from reglages where owner_id = p_owner), 15);
$$;

-- ------------------------------------------------------------ Choix de chaque responsable
create table if not exists public.alertes_prefs (
  user_id uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  prefs jsonb not null default '{}'::jsonb,           -- { "retard": true, "annulation": false, … }
  updated_at timestamptz not null default now()
);
alter table public.alertes_prefs enable row level security;
revoke all on public.alertes_prefs from anon, authenticated;
grant select, insert, update on public.alertes_prefs to authenticated;
grant all on public.alertes_prefs to service_role;
drop policy if exists "alertes_prefs_miennes" on public.alertes_prefs;
create policy "alertes_prefs_miennes" on public.alertes_prefs for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid() and public.peut_gerer());

-- Réglage par défaut quand le responsable n'a encore rien choisi
create or replace function public.alerte_defaut(p_type text) returns boolean language sql immutable as $$
  select p_type not in ('annulation', 'hors_planning', 'depart_anticipe');
$$;
-- Alertes réservées aux administrateurs (registre du personnel)
create or replace function public.alerte_admin_seul(p_type text) returns boolean language sql immutable as $$
  select p_type in ('titre_sejour', 'fin_contrat');
$$;

-- ------------------------------------------------------------ Alertes reçues (une ligne par destinataire)
create table if not exists public.alertes_equipe (
  id bigint generated always as identity primary key,
  owner_id uuid not null references auth.users(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  type text not null check (char_length(type) <= 30),
  employee_id uuid references public.employees(id) on delete cascade,
  titre text not null check (char_length(titre) <= 140),
  corps text not null default '' check (char_length(corps) <= 300),
  vue text not null default '' check (char_length(vue) <= 20),
  cle text not null check (char_length(cle) <= 200),   -- évite d'envoyer deux fois la même alerte
  created_at timestamptz not null default now(),
  lu_le timestamptz,
  push_le timestamptz,
  unique (user_id, cle)
);
create index if not exists alertes_equipe_user_date on public.alertes_equipe (user_id, created_at desc);
create index if not exists alertes_equipe_a_pousser on public.alertes_equipe (created_at) where push_le is null;
alter table public.alertes_equipe enable row level security;
revoke all on public.alertes_equipe from anon, authenticated;
grant select on public.alertes_equipe to authenticated;
grant update (lu_le) on public.alertes_equipe to authenticated;
grant all on public.alertes_equipe to service_role;
drop policy if exists "alertes_lecture" on public.alertes_equipe;
create policy "alertes_lecture" on public.alertes_equipe for select to authenticated
  using (user_id = auth.uid() and public.peut_gerer());
drop policy if exists "alertes_lues" on public.alertes_equipe;
create policy "alertes_lues" on public.alertes_equipe for update to authenticated
  using (user_id = auth.uid() and public.peut_gerer()) with check (user_id = auth.uid());

-- ------------------------------------------------------------ Téléphones abonnés aux notifications
create table if not exists public.push_abonnements (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  endpoint text not null unique check (char_length(endpoint) <= 1000 and endpoint like 'https://%'),
  p256dh text not null check (char_length(p256dh) <= 200),
  auth text not null check (char_length(auth) <= 100),
  appareil text not null default '' check (char_length(appareil) <= 120),
  created_at timestamptz not null default now()
);
create index if not exists push_abonnements_user on public.push_abonnements (user_id);
alter table public.push_abonnements enable row level security;
revoke all on public.push_abonnements from anon, authenticated;
grant select on public.push_abonnements to authenticated;
grant all on public.push_abonnements to service_role;
drop policy if exists "push_mes_appareils" on public.push_abonnements;
create policy "push_mes_appareils" on public.push_abonnements for select to authenticated using (user_id = auth.uid());

create or replace function public.push_abonner(p_endpoint text, p_p256dh text, p_auth text, p_appareil text default '') returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or not public.peut_gerer() then raise exception 'Accès refusé.'; end if;
  if p_endpoint !~ '^https://' or char_length(p_endpoint) > 1000 or coalesce(p_p256dh, '') = '' or coalesce(p_auth, '') = '' then
    raise exception 'Abonnement aux notifications invalide.';
  end if;
  -- Un appareil n'appartient qu'à la dernière personne connectée dessus
  delete from push_abonnements where endpoint = p_endpoint;
  insert into push_abonnements (user_id, endpoint, p256dh, auth, appareil)
  values (auth.uid(), p_endpoint, left(p_p256dh, 200), left(p_auth, 100), left(coalesce(p_appareil, ''), 120));
end $$;

create or replace function public.push_desabonner(p_endpoint text) returns void
language sql security definer set search_path = public as $$
  delete from push_abonnements where endpoint = p_endpoint and user_id = auth.uid();
$$;
revoke all on function public.push_abonner(text, text, text, text), public.push_desabonner(text) from public, anon;
grant execute on function public.push_abonner(text, text, text, text), public.push_desabonner(text) to authenticated;

-- ------------------------------------------------------------ Paramètres internes (jamais lisibles depuis l'appli)
create table if not exists public.alertes_systeme (
  id int primary key default 1 check (id = 1),
  secret text not null default replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
  url_fonction text not null default '',
  vapid_public text,      -- clés de notification, créées automatiquement par la fonction serveur
  vapid_private text
);
alter table public.alertes_systeme enable row level security;
revoke all on public.alertes_systeme from anon, authenticated;
grant all on public.alertes_systeme to service_role;
insert into public.alertes_systeme (id, url_fonction) values (1, 'https://hgxpvmviywaudtrhosdl.supabase.co/functions/v1/notifier')
on conflict (id) do nothing;

-- ------------------------------------------------------------ Petits outils de mise en forme
create or replace function public.jour_fr(d date) returns text language sql immutable as $$
  select (array['lun.', 'mar.', 'mer.', 'jeu.', 'ven.', 'sam.', 'dim.'])[extract(isodow from d)::int] || ' '
    || extract(day from d)::int || ' '
    || (array['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'])[extract(month from d)::int];
$$;
create or replace function public.heure_fr(t timestamptz) returns text language sql stable as $$
  select to_char(t at time zone 'Europe/Paris', 'HH24"h"MI');
$$;
create or replace function public.nom_court(p_prenom text, p_nom text) returns text language sql immutable as $$
  select p_prenom || case when coalesce(p_nom, '') <> '' then ' ' || left(p_nom, 1) || '.' else '' end;
$$;
-- Intitulé d'une demande. Les absences liées à la santé ou à la famille ne sont jamais détaillées dans une
-- notification (elle peut s'afficher sur l'écran verrouillé) : le détail se lit dans l'appli.
create or replace function public.libelle_demande(p_type text) returns text language sql immutable as $$
  select case p_type
    when 'conges' then 'Congés payés' when 'repos' then 'Jour off' when 'soiree' then 'Soirée off'
    when 'recuperation' then 'Récupération' when 'indispo' then 'Indisponibilité' when 'sans_solde' then 'Congé sans solde'
    when 'formation' then 'Formation' else 'Absence' end;
$$;

-- ------------------------------------------------------------ Création et envoi des alertes
-- Destinataires : le gérant (propriétaire) + managers et administrateurs actifs, sauf la personne concernée,
-- chacun selon ses choix.
create or replace function public.alerte_creer(p_owner uuid, p_type text, p_employee uuid, p_titre text, p_corps text, p_vue text, p_cle text)
returns int language plpgsql security definer set search_path = public as $$
declare n int := 0; u record;
begin
  for u in
    select p_owner as uid, true as admin
    union
    select e.user_id, e.access_level = 'admin' from employees e
     where e.owner_id = p_owner and e.active and e.user_id is not null
       and e.access_level in ('manager', 'admin') and e.id is distinct from p_employee
  loop
    continue when public.alerte_admin_seul(p_type) and not u.admin;
    continue when not coalesce((select (ap.prefs ->> p_type)::boolean from alertes_prefs ap where ap.user_id = u.uid), public.alerte_defaut(p_type));
    insert into alertes_equipe (owner_id, user_id, type, employee_id, titre, corps, vue, cle)
    values (p_owner, u.uid, p_type, p_employee, left(p_titre, 140), left(coalesce(p_corps, ''), 300), coalesce(p_vue, ''), left(p_cle, 200))
    on conflict (user_id, cle) do nothing;
    if found then n := n + 1; end if;
  end loop;
  return n;
end $$;

-- Demande à la fonction serveur d'envoyer les notifications en attente (appel asynchrone, ne bloque rien)
create or replace function public.alertes_pousser() returns void
language plpgsql security definer set search_path = public as $$
declare s alertes_systeme;
begin
  select * into s from alertes_systeme where id = 1;
  if s.url_fonction = '' then return; end if;
  perform net.http_post(url := s.url_fonction, body := jsonb_build_object('action', 'envoyer'),
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-schedule-secret', s.secret));
exception when others then null;
end $$;

-- Une alerte ne doit jamais empêcher un pointage ou une demande : toute erreur est ignorée
create or replace function public.alerte(p_owner uuid, p_type text, p_employee uuid, p_titre text, p_corps text, p_vue text, p_cle text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if public.alerte_creer(p_owner, p_type, p_employee, p_titre, p_corps, p_vue, p_cle) > 0 then perform public.alertes_pousser(); end if;
exception when others then null;
end $$;

-- ------------------------------------------------------------ Demandes d'absence
create or replace function public.alerte_requests() returns trigger
language plpgsql security definer set search_path = public as $$
declare e employees; periode text; nom text;
begin
  select * into e from employees where id = new.employee_id;
  if e.id is null then return null; end if;
  nom := nom_court(e.first_name, e.last_name);
  periode := case when new.date_from = new.date_to then 'le ' || jour_fr(new.date_from)
    else 'du ' || jour_fr(new.date_from) || ' au ' || jour_fr(new.date_to) end;
  if tg_op = 'INSERT' then
    if new.status = 'attente' then
      perform alerte(new.owner_id, 'demande', e.id, nom || ' : nouvelle demande', libelle_demande(new.type) || ' ' || periode || ', à valider.', 'demandes', 'demande:' || new.id);
    elsif new.status = 'acceptee' and not new.vu then
      perform alerte(new.owner_id, 'absence', e.id, nom || ' : absence déclarée', 'Absence ' || periode || ' (détail dans l''appli).', 'demandes', 'absence:' || new.id);
    end if;
  elsif auth.uid() is not distinct from e.user_id then   -- action du salarié lui-même
    if new.status = 'annulee' and old.status = 'attente' then
      perform alerte(new.owner_id, 'annulation', e.id, nom || ' a annulé sa demande', libelle_demande(new.type) || ' ' || periode || ' (demande retirée).', 'demandes', 'annulation:' || new.id);
    end if;
    if new.justificatif is not null and new.justificatif is distinct from old.justificatif then
      perform alerte(new.owner_id, 'justificatif', e.id, nom || ' : justificatif reçu', 'Pour l''absence ' || periode || ', à vérifier dans l''appli.', 'demandes', 'justificatif:' || new.id || ':' || md5(new.justificatif));
    end if;
  end if;
  return null;
exception when others then return null;
end $$;
drop trigger if exists alertes_requests on public.requests;
create trigger alertes_requests after insert or update on public.requests
  for each row execute function public.alerte_requests();

-- ------------------------------------------------------------ Pointages (tablette)
create or replace function public.alerte_pointages() returns trigger
language plpgsql security definer set search_path = public as $$
declare e employees; nom text; seuil int; ecart int; total int; maxi int;
  c_id uuid; c_debut timestamptz; c_heure time; c_fin timestamptz; a_local timestamp; d_local timestamp;
begin
  if new.modifie_par_gerant then return null; end if;          -- correction faite par un responsable
  select * into e from employees where id = new.employee_id;
  if e.id is null then return null; end if;
  nom := nom_court(e.first_name, e.last_name);
  seuil := seuil_retard(new.owner_id);

  if tg_op = 'INSERT' then
    -- Créneau prévu le plus proche de l'heure d'arrivée (2 créneaux possibles en cas de coupure)
    select s.id, (s.day + s.start_time) at time zone 'Europe/Paris', s.start_time into c_id, c_debut, c_heure
      from shifts s where s.employee_id = new.employee_id and s.day = new.day
      order by abs(extract(epoch from (new.start_at - ((s.day + s.start_time) at time zone 'Europe/Paris')))) limit 1;
    if c_id is null then
      perform alerte(new.owner_id, 'hors_planning', e.id, nom || ' a pointé sans créneau prévu',
        'Arrivée pointée à ' || heure_fr(new.start_at) || ' le ' || jour_fr(new.day) || '.', 'heures', 'hors_planning:' || new.id);
    else
      ecart := floor(extract(epoch from (new.start_at - c_debut)) / 60);
      if ecart > seuil then
        perform alerte(new.owner_id, 'retard', e.id, nom || ' : ' || ecart || ' min de retard',
          'Arrivée pointée à ' || heure_fr(new.start_at) || ' pour un début prévu à ' || to_char(c_heure, 'HH24"h"MI') || '.', 'heures', 'retard:' || new.id);
      end if;
    end if;
    a_local := new.start_at at time zone 'Europe/Paris';
    if e.is_minor and (a_local::time < '06:00' or a_local::time >= '22:00') then
      perform alerte(new.owner_id, 'depassement', e.id, nom || ' (mineur) : travail de nuit',
        'Arrivée pointée à ' || heure_fr(new.start_at) || ' : un mineur ne peut pas travailler entre 22h et 6h.', 'heures', 'nuit:' || new.id);
    end if;
    return null;
  end if;

  -- Départ pointé
  if old.end_at is not null or new.end_at is null then return null; end if;
  select (s.day + s.end_time + case when s.end_time <= s.start_time then interval '1 day' else interval '0' end) at time zone 'Europe/Paris'
    into c_fin
    from shifts s where s.employee_id = new.employee_id and s.day = new.day
      and ((s.day + s.start_time) at time zone 'Europe/Paris') <= new.end_at
    order by s.start_time desc limit 1;
  if c_fin is not null and extract(epoch from (c_fin - new.end_at)) / 60 > seuil then
    perform alerte(new.owner_id, 'depart_anticipe', e.id, nom || ' est parti(e) en avance',
      'Départ pointé à ' || heure_fr(new.end_at) || ' pour une fin prévue à ' || heure_fr(c_fin) || '.', 'heures', 'depart:' || new.id);
  end if;
  select coalesce(sum(extract(epoch from (p.end_at - p.start_at)) / 60 - p.pause), 0)::int into total
    from pointages p where p.employee_id = new.employee_id and p.day = new.day and p.end_at is not null;
  maxi := case when e.is_minor then 480 when e.role = 'cuisine' then 660 else 690 end;
  if total > maxi then
    perform alerte(new.owner_id, 'depassement', e.id, nom || ' : durée maximale dépassée',
      to_char(make_interval(mins => total), 'FMHH24"h"MI') || ' pointées le ' || jour_fr(new.day) || ' (maximum ' || to_char(make_interval(mins => maxi), 'FMHH24"h"MI') || ').',
      'heures', 'duree:' || new.employee_id || ':' || new.day);
  end if;
  d_local := new.end_at at time zone 'Europe/Paris';
  if e.is_minor and (d_local::time > '22:00' or d_local::time < '06:00') then
    perform alerte(new.owner_id, 'depassement', e.id, nom || ' (mineur) : travail de nuit',
      'Départ pointé à ' || heure_fr(new.end_at) || ' : un mineur ne peut pas travailler entre 22h et 6h.', 'heures', 'nuit:' || new.id || ':depart');
  end if;
  return null;
exception when others then return null;
end $$;
drop trigger if exists alertes_pointages on public.pointages;
create trigger alertes_pointages after insert or update of end_at on public.pointages
  for each row execute function public.alerte_pointages();

-- ------------------------------------------------------------ Code pointeuse bloqué (5 erreurs)
create or replace function public.alerte_code_bloque() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.pin_bloque_jusqu is not null and new.pin_bloque_jusqu > now()
     and (old.pin_bloque_jusqu is null or old.pin_bloque_jusqu <= now()) then
    perform alerte(new.owner_id, 'code_bloque', new.id, 'Code pointeuse bloqué : ' || nom_court(new.first_name, new.last_name),
      '5 codes faux d''affilée sur la tablette : pointage bloqué 15 minutes.', 'heures',
      'code_bloque:' || new.id || ':' || floor(extract(epoch from new.pin_bloque_jusqu)));
  end if;
  return null;
exception when others then return null;
end $$;
drop trigger if exists alertes_code_bloque on public.employees;
create trigger alertes_code_bloque after update of pin_bloque_jusqu on public.employees
  for each row execute function public.alerte_code_bloque();

-- ------------------------------------------------------------ Vérifications régulières (toutes les 5 minutes)
create or replace function public.alertes_verifier() returns void
language plpgsql security definer set search_path = public as $$
declare r record; n int := 0; loc timestamp := now() at time zone 'Europe/Paris'; auj date := (now() at time zone 'Europe/Paris')::date;
  lundi date; palier text;
begin
  -- 1. Salarié pas arrivé : rien de pointé X min après l'heure prévue, sans absence posée (semaines publiées)
  for r in
    select s.id, s.owner_id, s.employee_id, s.start_time, e.first_name, e.last_name
    from shifts s join employees e on e.id = s.employee_id and e.active
    where s.day between auj - 1 and auj
      and ((s.day + s.start_time) at time zone 'Europe/Paris') between now() - interval '3 hours'
          and now() - make_interval(mins => seuil_retard(s.owner_id))
      and s.created_at < ((s.day + s.start_time) at time zone 'Europe/Paris')
      and exists (select 1 from published_weeks pw where pw.owner_id = s.owner_id and s.day between pw.week_start and pw.week_start + 6)
      and not exists (select 1 from pointages p where p.employee_id = s.employee_id
            and p.start_at >= ((s.day + s.start_time) at time zone 'Europe/Paris') - interval '3 hours'
            and (p.end_at is null or p.end_at > ((s.day + s.start_time) at time zone 'Europe/Paris')))
      and not exists (select 1 from requests q where q.employee_id = s.employee_id and q.status = 'acceptee'
            and s.day between q.date_from and q.date_to and not (q.type = 'soiree' and s.start_time < '18:00'))
  loop
    n := n + alerte_creer(r.owner_id, 'non_pointe', r.employee_id, nom_court(r.first_name, r.last_name) || ' n''est pas arrivé(e)',
      'Prévu(e) à ' || to_char(r.start_time, 'HH24"h"MI') || ' : pas de pointage d''arrivée ni d''absence posée.', 'heures', 'non_pointe:' || r.id);
  end loop;

  -- 2. Départ oublié : toujours « en service » 1 h après la fin prévue (10 h après l'arrivée sans créneau)
  for r in
    select p.id, p.owner_id, p.employee_id, p.start_at, e.first_name, e.last_name,
      (select max((s.day + s.end_time + case when s.end_time <= s.start_time then interval '1 day' else interval '0' end) at time zone 'Europe/Paris')
         from shifts s where s.employee_id = p.employee_id and s.day = p.day) as fin_prevue
    from pointages p join employees e on e.id = p.employee_id
    where p.end_at is null and p.start_at > now() - interval '16 hours'
  loop
    if (r.fin_prevue is not null and now() > r.fin_prevue + interval '1 hour')
       or (r.fin_prevue is null and now() > r.start_at + interval '10 hours') then
      n := n + alerte_creer(r.owner_id, 'oubli_depart', r.employee_id, 'Départ non pointé : ' || nom_court(r.first_name, r.last_name),
        'Toujours « en service » depuis ' || heure_fr(r.start_at)
        || coalesce(' (fin prévue à ' || heure_fr(r.fin_prevue) || ')', '') || '. Corrige le pointage dans Heures.', 'heures', 'oubli_depart:' || r.id);
    end if;
  end loop;

  -- 3. Rappel : planning de la semaine suivante pas encore publié (jeudi à partir de 10 h, jusqu'au dimanche)
  lundi := auj - extract(isodow from auj)::int + 8;
  if extract(isodow from auj) > 4 or (extract(isodow from auj) = 4 and extract(hour from loc) >= 10) then
    for r in
      select distinct e.owner_id from employees e where e.active
        and not exists (select 1 from published_weeks pw where pw.owner_id = e.owner_id and pw.week_start = lundi)
    loop
      n := n + alerte_creer(r.owner_id, 'publication', null, 'Planning de la semaine prochaine pas encore publié',
        'Semaine du ' || jour_fr(lundi) || ' : publie-le pour que l''équipe connaisse ses horaires.', 'planning', 'publication:' || lundi);
    end loop;
  end if;

  -- 4. Registre du personnel (administrateurs), à partir de 9 h
  if extract(hour from loc) >= 9 then
    for r in
      select g.id, g.owner_id, g.employee_id, g.prenoms, g.nom, g.titre_expiration from registre g
      where g.date_sortie is null and g.titre_expiration is not null and g.titre_expiration <= auj + 60
    loop
      palier := case when r.titre_expiration < auj then 'expire' when r.titre_expiration <= auj + 7 then '7'
        when r.titre_expiration <= auj + 30 then '30' else '60' end;
      n := n + alerte_creer(r.owner_id, 'titre_sejour', r.employee_id,
        'Titre de travail : ' || split_part(r.prenoms, ' ', 1) || ' ' || upper(r.nom),
        case when palier = 'expire' then 'Expiré le ' || jour_fr(r.titre_expiration) || ' : il ne peut plus travailler sans titre valable (ou récépissé de renouvellement).'
          else 'Expire le ' || jour_fr(r.titre_expiration) || ' : demande-lui le nouveau titre ou le récépissé de renouvellement.' end,
        'registre', 'titre_sejour:' || r.id || ':' || r.titre_expiration || ':' || palier);
    end loop;
    for r in
      select g.id, g.owner_id, g.employee_id, g.prenoms, g.nom, g.type_contrat, g.date_fin_prevue from registre g
      where g.date_sortie is null and g.date_fin_prevue between auj and auj + 15
        and g.type_contrat in ('CDD', 'CDD_usage', 'apprentissage', 'professionnalisation', 'stage')
    loop
      n := n + alerte_creer(r.owner_id, 'fin_contrat', r.employee_id,
        'Fin de contrat : ' || split_part(r.prenoms, ' ', 1) || ' ' || upper(r.nom),
        case r.type_contrat when 'stage' then 'Fin de stage' when 'apprentissage' then 'Fin d''apprentissage' else 'Fin de contrat' end
        || ' prévue le ' || jour_fr(r.date_fin_prevue) || ' : renouvellement, embauche ou documents de fin de contrat à préparer.',
        'registre', 'fin_contrat:' || r.id || ':' || r.date_fin_prevue);
    end loop;
  end if;

  -- 5. Ménage : les alertes sont gardées 90 jours
  delete from alertes_equipe where created_at < now() - interval '90 days';

  -- Envoi (y compris les notifications restées en attente après une coupure réseau)
  if n > 0 or exists (select 1 from alertes_equipe where push_le is null and created_at > now() - interval '2 hours') then
    perform alertes_pousser();
  end if;
end $$;

revoke all on function public.seuil_retard(uuid), public.alerte_creer(uuid, text, uuid, text, text, text, text),
  public.alertes_pousser(), public.alerte(uuid, text, uuid, text, text, text, text), public.alertes_verifier()
  from public, anon, authenticated;

-- Tâche planifiée (remplacée si elle existe déjà)
select cron.schedule('schedule-alertes', '*/5 * * * *', 'select public.alertes_verifier()');
