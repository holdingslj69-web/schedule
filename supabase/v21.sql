-- =====================================================================
-- Schedule v21 : version commerciale (à exécuter après v20.sql, ré-exécutable)
--  - chaque établissement client : nom, date d'inscription, CGU/CGV et accord de traitement des données (RGPD art. 28)
--    acceptés et datés (versions), consentement séparé et facultatif aux communications ;
--  - essai gratuit, puis abonnement activé par l'éditeur ; après l'essai (et 7 jours de grâce), le planning, l'équipe et
--    les publications sont bloqués dans la base, mais la pointeuse, les relevés et l'export restent toujours possibles ;
--  - nom de l'établissement, créneaux rapides et pauses repas propres à chaque établissement (Réglages) ;
--  - export complet des données de l'établissement (portabilité) et demande de résiliation ;
--  - les établissements déjà présents (Le Bistrot) passent en « interne » : illimité, rien ne change pour eux.
-- =====================================================================

-- ------------------------------------------------------------------ Réglages propres à chaque établissement
alter table public.reglages add column if not exists nom_etablissement text not null default '' check (char_length(nom_etablissement) <= 80);
alter table public.reglages add column if not exists creneaux jsonb;        -- null : créneaux par défaut de l'appli
alter table public.reglages add column if not exists pauses_staff jsonb;    -- null : pauses par défaut de l'appli

-- ------------------------------------------------------------------ Établissements clients et abonnement
create table if not exists public.etablissements (
  owner_id uuid primary key references auth.users(id) on delete cascade,
  nom text not null check (char_length(nom) between 1 and 80),
  cree_le timestamptz not null default now(),
  statut text not null default 'essai' check (statut in ('interne', 'essai', 'actif', 'suspendu', 'resilie')),
  essai_jusqu date,
  actif_jusqu date,                       -- abonnement payé jusqu'à cette date (activé par l'éditeur)
  cgu_version text not null default '',
  cgu_acceptees_le timestamptz,
  dpa_version text not null default '',  -- accord de traitement des données (RGPD art. 28)
  dpa_accepte_le timestamptz,
  communications boolean not null default false,   -- consentement séparé, jamais pré-coché
  resiliation_demandee_le timestamptz,
  note_editeur text not null default ''
);
alter table public.etablissements enable row level security;
revoke all on public.etablissements from anon, authenticated;
grant select on public.etablissements to authenticated;
drop policy if exists etablissements_lecture on public.etablissements;
create policy etablissements_lecture on public.etablissements for select to authenticated
  using (owner_id = public.mon_etablissement() and public.est_admin());

-- Historique des acceptations (preuve : qui, quand, quelle version) — jamais modifié
create table if not exists public.acceptations (
  id bigserial primary key,
  owner_id uuid not null references auth.users(id) on delete cascade,
  user_id uuid not null,
  document text not null check (document in ('cgu', 'dpa', 'communications_oui', 'communications_non', 'resiliation', 'annulation_resiliation')),
  version text not null default '',
  le timestamptz not null default now()
);
alter table public.acceptations enable row level security;
revoke all on public.acceptations from anon, authenticated;
create or replace function public.acceptations_figees() returns trigger language plpgsql as $$
begin raise exception 'Historique des acceptations : aucune modification ni suppression.'; end $$;
drop trigger if exists acceptations_figees on public.acceptations;
create trigger acceptations_figees before update on public.acceptations for each row execute function public.acceptations_figees();

-- Établissements déjà présents (avant la version commerciale) : interne, illimité
insert into public.etablissements (owner_id, nom, statut, essai_jusqu)
select o, 'Le Bistrot', 'interne', null from (
  select owner_id o from public.employees union select owner_id from public.reglages) x
where o is not null and exists (select 1 from auth.users u where u.id = x.o)
on conflict (owner_id) do nothing;

-- Durée de l'essai et de la grâce après l'essai
create or replace function public.abonnement_jours_essai() returns int language sql immutable as $$ select 30 $$;
create or replace function public.abonnement_jours_grace() returns int language sql immutable as $$ select 7 $$;

-- L'établissement peut-il modifier son planning et son équipe ? (interne, essai en cours, abonnement en cours, ou grâce)
create or replace function public.abonnement_ok(p_owner uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select case
      when e.statut = 'interne' then true
      when e.statut in ('suspendu', 'resilie') then false
      when e.statut = 'actif' then coalesce(e.actif_jusqu, current_date) + public.abonnement_jours_grace() >= current_date
      else coalesce(e.essai_jusqu, current_date) + public.abonnement_jours_grace() >= current_date end
    from etablissements e where e.owner_id = p_owner), true);   -- pas de fiche : base d'avant la version commerciale
$$;

-- Blocage dans la base (et pas seulement à l'écran) : planning, équipe et publication. Pointages, relevés, demandes et export restent libres.
create or replace function public.abonnement_verifier() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  -- Comptes, codes d'accès et pointeuse : toujours possibles (un salarié doit pouvoir se connecter et pointer)
  if tg_table_name = 'employees' and tg_op = 'UPDATE' and (to_jsonb(new) - array['user_id', 'login', 'code_hash', 'code_expires', 'code_tries', 'pin_hash', 'pin_tries',
      'pin_bloque_jusqu', 'pin_defini', 'bulletin_papier', 'bulletin_papier_le', 'bulletins_remis_le'])
    = (to_jsonb(old) - array['user_id', 'login', 'code_hash', 'code_expires', 'code_tries', 'pin_hash', 'pin_tries',
      'pin_bloque_jusqu', 'pin_defini', 'bulletin_papier', 'bulletin_papier_le', 'bulletins_remis_le']) then return new; end if;
  if not public.abonnement_ok(coalesce(new.owner_id, public.mon_etablissement())) then
    raise exception 'ABONNEMENT: L''essai gratuit est terminé : abonne-toi pour continuer à modifier le planning et l''équipe (Réglages › Abonnement). Tes données restent consultables et exportables.';
  end if;
  return new;
end $$;
do $$ declare t text; begin
  foreach t in array array['shifts', 'employees', 'published_weeks'] loop
    execute format('drop trigger if exists %I on public.%I', t || '_abonnement', t);
    execute format('create trigger %I before insert or update on public.%I for each row execute function public.abonnement_verifier()', t || '_abonnement', t);
  end loop;
end $$;

-- Inscription : le compte qui vient d'être créé devient le gérant de son établissement
create or replace function public.etablissement_creer(p_nom text, p_cgu_version text, p_dpa_version text, p_communications boolean default false) returns json
language plpgsql security definer set search_path = public as $$
declare u uuid := auth.uid(); e etablissements;
begin
  if u is null then raise exception 'Connecte-toi d''abord.'; end if;
  if exists (select 1 from employees where user_id = u) then raise exception 'Ce compte est un compte salarié : il ne peut pas créer d''établissement.'; end if;
  if coalesce(trim(p_nom), '') = '' then raise exception 'Indique le nom de ton établissement.'; end if;
  if coalesce(p_cgu_version, '') = '' or coalesce(p_dpa_version, '') = '' then
    raise exception 'Il faut accepter les conditions générales et l''accord de traitement des données.'; end if;
  select * into e from etablissements where owner_id = u;
  if e.owner_id is not null then return json_build_object('deja', true, 'statut', e.statut); end if;
  insert into etablissements (owner_id, nom, statut, essai_jusqu, cgu_version, cgu_acceptees_le, dpa_version, dpa_accepte_le, communications)
  values (u, left(trim(p_nom), 80), 'essai', current_date + abonnement_jours_essai(), p_cgu_version, now(), p_dpa_version, now(), coalesce(p_communications, false));
  insert into reglages (owner_id, nom_etablissement) values (u, left(trim(p_nom), 80))
    on conflict (owner_id) do update set nom_etablissement = excluded.nom_etablissement;
  insert into acceptations (owner_id, user_id, document, version) values (u, u, 'cgu', p_cgu_version), (u, u, 'dpa', p_dpa_version),
    (u, u, case when p_communications then 'communications_oui' else 'communications_non' end, '');
  return json_build_object('deja', false, 'statut', 'essai', 'essai_jusqu', current_date + abonnement_jours_essai());
end $$;

-- État de l'abonnement (pour l'écran) — tout le monde dans l'établissement voit le statut, seuls les administrateurs voient le détail
create or replace function public.mon_abonnement() returns json
language plpgsql stable security definer set search_path = public as $$
declare o uuid := public.mon_etablissement(); e etablissements; fin date; rg reglages;
begin
  if o is null then return json_build_object('statut', 'aucun'); end if;
  select * into e from etablissements where owner_id = o;
  select * into rg from reglages where owner_id = o;
  if e.owner_id is null then
    return json_build_object('statut', case when exists (select 1 from employees where owner_id = o) or rg.owner_id is not null
      then 'interne' else 'a_creer' end, 'ok', true, 'nom', nullif(rg.nom_etablissement, ''), 'creneaux', rg.creneaux, 'pauses_staff', rg.pauses_staff);
  end if;
  fin := case e.statut when 'essai' then e.essai_jusqu when 'actif' then e.actif_jusqu end;
  return json_build_object('statut', e.statut, 'nom', coalesce(nullif(rg.nom_etablissement, ''), e.nom), 'ok', abonnement_ok(o), 'fin', fin,
    'creneaux', rg.creneaux, 'pauses_staff', rg.pauses_staff,
    'jours_restants', case when fin is null then null else fin - current_date end, 'grace', abonnement_jours_grace(),
    'resiliation_demandee_le', e.resiliation_demandee_le,
    'cgu_version', case when public.est_admin() then e.cgu_version end, 'dpa_version', case when public.est_admin() then e.dpa_version end,
    'communications', case when public.est_admin() then e.communications end, 'cree_le', case when public.est_admin() then e.cree_le end);
end $$;

-- Nouvelle version des CGU / de l'accord de traitement : acceptation par le gérant
create or replace function public.accepter_documents(p_cgu_version text, p_dpa_version text) returns void
language plpgsql security definer set search_path = public as $$
declare o uuid := public.mon_etablissement();
begin
  if public.mon_niveau() <> 'proprietaire' then raise exception 'Seul le gérant titulaire du compte peut accepter les conditions.'; end if;
  update etablissements set cgu_version = p_cgu_version, cgu_acceptees_le = now(), dpa_version = p_dpa_version, dpa_accepte_le = now() where owner_id = o;
  insert into acceptations (owner_id, user_id, document, version) values (o, auth.uid(), 'cgu', p_cgu_version), (o, auth.uid(), 'dpa', p_dpa_version);
end $$;

create or replace function public.communications_choisir(p_oui boolean) returns void
language plpgsql security definer set search_path = public as $$
declare o uuid := public.mon_etablissement();
begin
  if public.mon_niveau() <> 'proprietaire' then raise exception 'Réservé au gérant titulaire du compte.'; end if;
  update etablissements set communications = coalesce(p_oui, false) where owner_id = o;
  insert into acceptations (owner_id, user_id, document) values (o, auth.uid(), case when p_oui then 'communications_oui' else 'communications_non' end);
end $$;

-- Résiliation : demandée par le gérant (effet en fin de période ; données conservées 3 mois puis supprimées par l'éditeur)
create or replace function public.resiliation_demander(p_oui boolean) returns json
language plpgsql security definer set search_path = public as $$
declare o uuid := public.mon_etablissement();
begin
  if public.mon_niveau() <> 'proprietaire' then raise exception 'Seul le gérant titulaire du compte peut résilier.'; end if;
  update etablissements set resiliation_demandee_le = case when p_oui then now() end where owner_id = o and statut <> 'interne';
  if not found then raise exception 'Rien à résilier pour cet établissement.'; end if;
  insert into acceptations (owner_id, user_id, document) values (o, auth.uid(), case when p_oui then 'resiliation' else 'annulation_resiliation' end);
  return mon_abonnement();
end $$;

-- Export complet des données de l'établissement (portabilité, fin de contrat, sauvegarde)
create or replace function public.etablissement_export() returns json
language plpgsql security definer set search_path = public as $$
declare o uuid := public.mon_etablissement(); r jsonb := '{}'::jsonb; t text; n jsonb;
begin
  if o is null or not public.est_admin() then raise exception 'Réservé au gérant et aux administrateurs.'; end if;
  foreach t in array array['etablissements', 'reglages', 'employeur', 'employees', 'shifts', 'published_weeks', 'planning_jours', 'horaires_restaurant',
      'requests', 'pointages', 'releves', 'salaires', 'registre', 'registre_historique', 'bulletins', 'mutuelle', 'mutuelle_salaries', 'feries_annee', 'acceptations'] loop
    if to_regclass('public.' || t) is null then continue; end if;
    execute format('select coalesce(jsonb_agg(to_jsonb(x) - %L - %L - %L), ''[]''::jsonb) from public.%I x where x.owner_id = $1', 'pin_hash', 'token_hash', 'code_hash', t) into n using o;
    r := r || jsonb_build_object(t, n);
  end loop;
  return json_build_object('logiciel', 'Schedule', 'exporte_le', now(), 'etablissement', o, 'donnees', r,
    'note', 'Export complet des données de l''établissement (format JSON ouvert). Les codes d''accès et mots de passe ne sont jamais exportés. Les fichiers déposés (justificatifs, bulletins) sont téléchargeables depuis l''appli.');
end $$;

-- ------------------------------------------------------------------ Éditeur (Yannis, depuis le SQL Editor) : suivi et activation des clients
create or replace function public.editeur_clients() returns table (owner_id uuid, email text, nom text, statut text, cree_le timestamptz, essai_jusqu date,
  actif_jusqu date, salaries bigint, resiliation_demandee_le timestamptz, communications boolean)
language sql stable security definer set search_path = public as $$
  select e.owner_id, u.email, e.nom, e.statut, e.cree_le, e.essai_jusqu, e.actif_jusqu,
    (select count(*) from employees x where x.owner_id = e.owner_id and x.active), e.resiliation_demandee_le, e.communications
  from etablissements e left join auth.users u on u.id = e.owner_id order by e.cree_le desc;
$$;
-- Exemple : select editeur_activer('client@exemple.fr', '2027-12-31');  (après réception du paiement)
create or replace function public.editeur_activer(p_email text, p_jusqu date) returns text
language plpgsql security definer set search_path = public as $$
declare o uuid;
begin
  select id into o from auth.users where lower(email) = lower(trim(p_email));
  if o is null then raise exception 'Aucun compte avec cette adresse.'; end if;
  update etablissements set statut = 'actif', actif_jusqu = p_jusqu where owner_id = o and statut <> 'interne';
  if not found then raise exception 'Pas d''établissement client pour ce compte.'; end if;
  return format('Abonnement actif jusqu''au %s', to_char(p_jusqu, 'DD/MM/YYYY'));
end $$;
create or replace function public.editeur_statut(p_email text, p_statut text, p_note text default '') returns text
language plpgsql security definer set search_path = public as $$
declare o uuid;
begin
  if p_statut not in ('essai', 'actif', 'suspendu', 'resilie') then raise exception 'Statut inconnu.'; end if;
  select id into o from auth.users where lower(email) = lower(trim(p_email));
  update etablissements set statut = p_statut, note_editeur = left(coalesce(p_note, ''), 300) where owner_id = o and statut <> 'interne';
  if not found then raise exception 'Pas d''établissement client pour ce compte.'; end if;
  return 'Statut : ' || p_statut;
end $$;
-- Prolonger un essai : select editeur_prolonger_essai('client@exemple.fr', 15);
create or replace function public.editeur_prolonger_essai(p_email text, p_jours int) returns text
language plpgsql security definer set search_path = public as $$
declare o uuid;
begin
  select id into o from auth.users where lower(email) = lower(trim(p_email));
  update etablissements set essai_jusqu = greatest(coalesce(essai_jusqu, current_date), current_date) + p_jours where owner_id = o and statut = 'essai';
  if not found then raise exception 'Pas d''essai en cours pour ce compte.'; end if;
  return 'Essai prolongé de ' || p_jours || ' jour(s)';
end $$;

-- ------------------------------------------------------------------ Droits
revoke all on function public.abonnement_ok(uuid), public.abonnement_verifier(), public.editeur_clients(), public.editeur_activer(text, date),
  public.editeur_statut(text, text, text), public.editeur_prolonger_essai(text, int) from public, anon, authenticated;
revoke all on function public.etablissement_creer(text, text, text, boolean), public.mon_abonnement(), public.accepter_documents(text, text),
  public.communications_choisir(boolean), public.resiliation_demander(boolean), public.etablissement_export() from public, anon;
grant execute on function public.etablissement_creer(text, text, text, boolean), public.mon_abonnement(), public.accepter_documents(text, text),
  public.communications_choisir(boolean), public.resiliation_demander(boolean), public.etablissement_export() to authenticated;

select 'Schedule v21 installée : version commerciale (établissements, essai, abonnement, export, résiliation)' as resultat;
