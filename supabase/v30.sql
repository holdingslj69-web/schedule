-- =====================================================================
-- Schedule v30 : base commune de la suite vendue (à exécuter après v29.sql, ré-exécutable)
--  - catalogue des modules (Schedule, Hygiène, Brigade, Documents, La Carte, Ma Com', Les Fidèles) et abonnement par module ;
--  - activation automatique après un paiement Stripe (fonction serveur « abonnement-stripe »), chaque avis traité une seule fois ;
--  - demandes d'aide du client, réponses du support ;
--  - console de l'éditeur (console.html) : double authentification obligatoire ;
--  - accès de dépannage : ouvert par le client seulement, limité dans le temps, en lecture seule, retirable, tracé ;
--    jamais les salaires, contrats, bulletins, justificatifs ni codes.
-- Le Bistrot (établissement « interne ») garde tout, sans abonnement.
-- La caisse n'est pas au catalogue : pas de vente sans certificat ou attestation valable.
-- =====================================================================

-- ------------------------------------------------------------------ Modules
create table if not exists public.suite_modules (
  code text primary key check (code ~ '^[a-z]{3,20}$'),
  nom text not null,
  phrase text not null default '',
  prix_ht numeric(8,2) check (prix_ht > 0),     -- par mois et par établissement ; vide tant que le prix n'est pas décidé
  en_vente boolean not null default false,
  ordre int not null default 100,
  constraint suite_modules_prix check (not en_vente or prix_ht is not null)
);
insert into public.suite_modules (code, nom, phrase, prix_ht, en_vente, ordre) values
  ('schedule',  'Schedule',    'Planning, pointeuse et relevés d''heures', 24.99, true, 10),
  ('hygiene',   'Hygiène',     'Relevés, nettoyage, livraisons et étiquettes', 15, false, 20),
  ('brigade',   'Achats & Marges', 'Factures, fiches techniques et marges, avec Documents', 15, false, 30),
  ('documents', 'Documents',   'Factures rangées et échéances à payer', null, false, 40),
  ('carte',     'La Carte',    'Carte du restaurant et QR code', 15, false, 50),
  ('macom',     'Ma Com''',    'Photos, publications et avis', 15, false, 60),
  ('fideles',   'Les Fidèles', 'Carte de fidélité et points', null, false, 70),
  ('iaplus',    'Plus d''IA',  '400 aides de l''IA de plus chaque mois', 9.99, false, 90)
on conflict (code) do nothing;      -- prix et mise en vente changés ensuite par l'éditeur : jamais écrasés
alter table public.suite_modules enable row level security;
revoke all on public.suite_modules from anon, authenticated;

create table if not exists public.suite_abonnements (
  owner_id uuid not null references public.etablissements(owner_id) on delete cascade,
  module text not null references public.suite_modules(code),
  actif_jusqu date not null,
  stripe_abonnement text not null default '',
  arret_demande boolean not null default false,
  maj_le timestamptz not null default now(),
  primary key (owner_id, module)
);
create index if not exists suite_abonnements_stripe on public.suite_abonnements (stripe_abonnement) where stripe_abonnement <> '';
alter table public.suite_abonnements enable row level security;
revoke all on public.suite_abonnements from anon, authenticated;

-- Un restaurant a-t-il droit à ce module ?
-- Interne : tout. Essai : les modules en vente. Ensuite : ce qui est payé (+ grâce). Suspendu ou résilié : rien.
create or replace function public.module_ok(p_owner uuid, p_module text) returns boolean
language sql stable security definer set search_path = public as $$
  select case
    when p_owner is null or not exists (select 1 from suite_modules where code = p_module) then false
    else coalesce((select case
        when e.statut = 'interne' then true
        when e.statut in ('suspendu', 'resilie') then false
        when p_module = 'schedule' then public.abonnement_ok(p_owner)
        when exists (select 1 from suite_abonnements a where a.owner_id = p_owner and a.module = p_module
                      and a.actif_jusqu + public.abonnement_jours_grace() >= current_date) then true
        when e.statut = 'essai' then public.abonnement_ok(p_owner) and (select m.en_vente from suite_modules m where m.code = p_module)
        else false end
      from etablissements e where e.owner_id = p_owner), true) end;   -- pas de fiche : base d'avant la version commerciale
$$;

create or replace function public.mes_modules() returns json
language plpgsql stable security definer set search_path = public as $$
declare o uuid := public.mon_etablissement();
begin
  if o is null then return '[]'::json; end if;
  return coalesce((select json_agg(json_build_object('code', m.code, 'nom', m.nom, 'phrase', m.phrase, 'ouvert', public.module_ok(o, m.code),
      'en_vente', m.en_vente, 'prix_ht', case when public.est_admin() then m.prix_ht end,
      'jusqu', case when public.est_admin() then a.actif_jusqu end, 'arret', coalesce(a.arret_demande, false)) order by m.ordre)
    from suite_modules m left join suite_abonnements a on a.module = m.code and a.owner_id = o
    where m.en_vente or public.module_ok(o, m.code)), '[]'::json);
end $$;

-- L'équipe sert à tous les modules : elle reste modifiable dès qu'un module est ouvert (ex. Hygiène sans Schedule)
do $$ declare d text := pg_get_functiondef('public.abonnement_verifier()'::regprocedure); begin
  if d not like '%suite_abonnements%' then
    execute replace(d, 'if not public.abonnement_ok(', 'if tg_table_name = ''employees'' and exists (select 1 from suite_abonnements a where a.owner_id = coalesce(new.owner_id, public.mon_etablissement())
      and a.actif_jusqu + public.abonnement_jours_grace() >= current_date and exists (select 1 from etablissements e where e.owner_id = a.owner_id and e.statut in (''essai'', ''actif''))) then return new; end if;
  if not public.abonnement_ok(');
  end if;
end $$;

-- ------------------------------------------------------------------ Paiements Stripe (appelé par la fonction serveur seulement)
create table if not exists public.suite_avis_stripe (
  id text primary key, type text not null default '', recu_le timestamptz not null default now()
);
alter table public.suite_avis_stripe enable row level security;
revoke all on public.suite_avis_stripe from anon, authenticated;

create or replace function public.suite_paiement(p_avis text, p_type text, p_owner uuid, p_modules text[], p_abonnement text, p_jusqu date) returns text
language plpgsql security definer set search_path = public as $$
declare m text; st text;
begin
  if coalesce(p_avis, '') = '' or p_jusqu is null then raise exception 'Avis de paiement incomplet.'; end if;
  select statut into st from etablissements where owner_id = p_owner for update;
  if st is null then raise exception 'Établissement inconnu.'; end if;
  if st = 'interne' then return 'interne'; end if;
  if p_modules is null or cardinality(p_modules) = 0 or exists (select 1 from unnest(p_modules) x where not exists (select 1 from suite_modules where code = x)) then
    raise exception 'Module inconnu.'; end if;
  insert into suite_avis_stripe (id, type) values (p_avis, left(coalesce(p_type, ''), 80)) on conflict do nothing;
  if not found then return 'deja_traite'; end if;
  foreach m in array p_modules loop
    insert into suite_abonnements (owner_id, module, actif_jusqu, stripe_abonnement) values (p_owner, m, p_jusqu, coalesce(p_abonnement, ''))
    on conflict (owner_id, module) do update set actif_jusqu = greatest(suite_abonnements.actif_jusqu, excluded.actif_jusqu),
      stripe_abonnement = excluded.stripe_abonnement, maj_le = now();
  end loop;
  -- Un paiement ne rouvre pas un compte suspendu ou résilié par l'éditeur : à voir dans la console
  if 'schedule' = any (p_modules) and st in ('essai', 'actif') then
    update etablissements set statut = 'actif', actif_jusqu = greatest(coalesce(actif_jusqu, p_jusqu), p_jusqu) where owner_id = p_owner;
  end if;
  return case when st in ('suspendu', 'resilie') then 'a_verifier' else 'actif' end;
end $$;

-- Arrêt demandé chez Stripe (ou annulé) : l'accès continue jusqu'à la date déjà payée
create or replace function public.suite_arret(p_abonnement text, p_arret boolean) returns int
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  update suite_abonnements set arret_demande = p_arret, maj_le = now() where stripe_abonnement = p_abonnement and p_abonnement <> '';
  get diagnostics n = row_count; return n;
end $$;

-- ------------------------------------------------------------------ Demandes d'aide
create table if not exists public.support_tickets (
  id uuid primary key default gen_random_uuid(),
  numero bigserial unique,
  owner_id uuid not null references public.etablissements(owner_id) on delete cascade,
  cree_par uuid not null,
  module text not null default 'schedule' references public.suite_modules(code),
  sujet text not null check (char_length(sujet) between 3 and 140),
  urgence text not null default 'normale' check (urgence in ('normale', 'bloquant')),
  statut text not null default 'nouveau' check (statut in ('nouveau', 'en_cours', 'attente_client', 'regle')),
  technique jsonb not null default '{}'::jsonb check (jsonb_typeof(technique) = 'object' and length(technique::text) <= 4000),
  cree_le timestamptz not null default now(),
  maj_le timestamptz not null default now()
);
create table if not exists public.support_messages (
  id bigserial primary key,
  ticket_id uuid not null references public.support_tickets(id) on delete cascade,
  auteur text not null check (auteur in ('client', 'support', 'brouillon')),   -- brouillon : préparé par l'IA, invisible du client
  texte text not null check (char_length(texte) between 1 and 5000),
  le timestamptz not null default now()
);
create index if not exists support_messages_ticket on public.support_messages (ticket_id, id);
create table if not exists public.support_acces (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.etablissements(owner_id) on delete cascade,
  accorde_par uuid not null,
  accorde_le timestamptz not null default now(),
  expire_le timestamptz not null,
  retire_le timestamptz,
  check (expire_le <= accorde_le + interval '72 hours')
);
create table if not exists public.support_journal (
  id bigserial primary key,
  owner_id uuid,                  -- sans lien : la trace reste même après la suppression du compte
  acteur uuid not null,
  action text not null,
  detail text not null default '',
  le timestamptz not null default now()
);
create or replace function public.support_journal_fige() returns trigger language plpgsql as $$
begin raise exception 'Journal du support : aucune modification ni suppression.'; end $$;
drop trigger if exists support_journal_fige on public.support_journal;
create trigger support_journal_fige before update or delete on public.support_journal for each row execute function public.support_journal_fige();
do $$ declare t text; begin
  foreach t in array array['support_tickets', 'support_messages', 'support_acces', 'support_journal'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
  end loop;
end $$;

-- Côté client (gérant et administrateurs)
create or replace function public.support_ouvrir(p_module text, p_sujet text, p_message text, p_urgence text default 'normale', p_technique jsonb default '{}'::jsonb) returns bigint
language plpgsql security definer set search_path = public as $$
declare o uuid := public.mon_etablissement(); t support_tickets;
begin
  if o is null or not public.est_admin() then raise exception 'Réservé au gérant et aux administrateurs.'; end if;
  if (select count(*) from support_tickets where owner_id = o and cree_le > now() - interval '1 day') >= 20 then
    raise exception 'Beaucoup de demandes aujourd''hui : réponds plutôt dans une demande déjà ouverte.'; end if;
  insert into support_tickets (owner_id, cree_par, module, sujet, urgence, technique)
  values (o, auth.uid(), p_module, trim(p_sujet), p_urgence, coalesce(p_technique, '{}'::jsonb)) returning * into t;
  insert into support_messages (ticket_id, auteur, texte) values (t.id, 'client', trim(p_message));
  return t.numero;
end $$;
create or replace function public.support_mes_demandes() returns json
language plpgsql stable security definer set search_path = public as $$
declare o uuid := public.mon_etablissement();
begin
  if o is null or not public.est_admin() then raise exception 'Réservé au gérant et aux administrateurs.'; end if;
  return json_build_object(
    'acces', (select json_build_object('expire_le', a.expire_le) from support_acces a where a.owner_id = o and a.retire_le is null and a.expire_le > now() order by a.expire_le desc limit 1),
    'passages', coalesce((select json_agg(json_build_object('le', j.le, 'action', j.action) order by j.id desc)
      from (select * from support_journal where owner_id = o and action = 'diagnostic' order by id desc limit 20) j), '[]'::json),
    'demandes', coalesce((select json_agg(json_build_object('id', t.id, 'numero', t.numero, 'module', t.module, 'sujet', t.sujet, 'statut', t.statut, 'cree_le', t.cree_le,
      'messages', (select json_agg(json_build_object('auteur', m.auteur, 'texte', m.texte, 'le', m.le) order by m.id) from support_messages m where m.ticket_id = t.id and m.auteur <> 'brouillon'))
      order by t.maj_le desc) from (select * from support_tickets where owner_id = o order by maj_le desc limit 30) t), '[]'::json));
end $$;
create or replace function public.support_repondre(p_ticket uuid, p_message text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.est_admin() then raise exception 'Réservé au gérant et aux administrateurs.'; end if;
  update support_tickets set statut = 'nouveau', maj_le = now() where id = p_ticket and owner_id = public.mon_etablissement();
  if not found then raise exception 'Demande introuvable.'; end if;
  insert into support_messages (ticket_id, auteur, texte) values (p_ticket, 'client', trim(p_message));
end $$;
-- Le client ouvre ou retire l'accès de dépannage : seul le gérant titulaire du compte peut l'ouvrir
create or replace function public.support_acces_ouvrir(p_heures int default 24) returns timestamptz
language plpgsql security definer set search_path = public as $$
declare o uuid := public.mon_etablissement(); fin timestamptz;
begin
  if public.mon_niveau() <> 'proprietaire' then raise exception 'Seul le gérant titulaire du compte peut autoriser le dépannage.'; end if;
  if p_heures is null or p_heures not between 1 and 72 then raise exception 'Durée : de 1 à 72 heures.'; end if;
  update support_acces set retire_le = now() where owner_id = o and retire_le is null and expire_le > now();
  insert into support_acces (owner_id, accorde_par, expire_le) values (o, auth.uid(), now() + make_interval(hours => p_heures)) returning expire_le into fin;
  insert into support_journal (owner_id, acteur, action, detail) values (o, auth.uid(), 'acces_ouvert', p_heures || ' h');
  return fin;
end $$;
create or replace function public.support_acces_retirer() returns void
language plpgsql security definer set search_path = public as $$
declare o uuid := public.mon_etablissement();
begin
  if o is null or not public.est_admin() then raise exception 'Réservé au gérant et aux administrateurs.'; end if;
  update support_acces set retire_le = now() where owner_id = o and retire_le is null and expire_le > now();
  if found then insert into support_journal (owner_id, acteur, action) values (o, auth.uid(), 'acces_retire'); end if;
end $$;

-- ------------------------------------------------------------------ Console de l'éditeur
-- Comptes autorisés : ajoutés seulement depuis le SQL Editor →  select editeur_ajouter('adresse@exemple.fr');
create table if not exists public.suite_editeurs (user_id uuid primary key references auth.users(id) on delete cascade, ajoute_le timestamptz not null default now());
alter table public.suite_editeurs enable row level security;
revoke all on public.suite_editeurs from anon, authenticated;
create or replace function public.editeur_ajouter(p_email text) returns text
language plpgsql security definer set search_path = public as $$
declare u uuid;
begin
  select id into u from auth.users where lower(email) = lower(trim(p_email));
  if u is null then raise exception 'Aucun compte avec cette adresse.'; end if;
  insert into suite_editeurs (user_id) values (u) on conflict do nothing;
  return 'Accès à la console donné. Au premier passage, la console demande d''activer la double authentification.';
end $$;
-- Mot de passe ET code du téléphone (niveau « aal2 » de Supabase) : sans le second, la console reste fermée
create or replace function public.console_moi() returns json
language sql stable security definer set search_path = public as $$
  select json_build_object('editeur', exists (select 1 from suite_editeurs where user_id = auth.uid()),
    'double', coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'aal', '') = 'aal2');
$$;
create or replace function public.console_verifier() returns void
language plpgsql stable security definer set search_path = public as $$
declare m json := public.console_moi();
begin
  if not (m->>'editeur')::boolean then raise exception 'Console réservée à l''éditeur.'; end if;
  if not (m->>'double')::boolean then raise exception 'Double authentification nécessaire.'; end if;
end $$;

create or replace function public.console_tableau() returns json
language plpgsql stable security definer set search_path = public as $$
begin
  perform public.console_verifier();
  return json_build_object(
    'clients', coalesce((select json_agg(json_build_object('id', e.owner_id, 'nom', e.nom, 'email', u.email, 'statut', e.statut, 'cree_le', e.cree_le,
        'fin', case e.statut when 'essai' then e.essai_jusqu when 'actif' then e.actif_jusqu end, 'resiliation', e.resiliation_demandee_le,
        'modules', coalesce((select json_agg(a.module order by a.module) from suite_abonnements a where a.owner_id = e.owner_id and a.actif_jusqu + abonnement_jours_grace() >= current_date), '[]'::json),
        'acces', (select max(x.expire_le) from support_acces x where x.owner_id = e.owner_id and x.retire_le is null and x.expire_le > now())) order by e.cree_le desc)
      from etablissements e left join auth.users u on u.id = e.owner_id where e.statut <> 'interne'), '[]'::json),
    'tickets', coalesce((select json_agg(json_build_object('id', t.id, 'numero', t.numero, 'client', t.owner_id, 'nom', e.nom, 'module', t.module, 'sujet', t.sujet, 'urgence', t.urgence,
        'statut', t.statut, 'cree_le', t.cree_le, 'maj_le', t.maj_le, 'technique', t.technique,
        'messages', (select json_agg(json_build_object('auteur', m.auteur, 'texte', m.texte, 'le', m.le) order by m.id) from support_messages m where m.ticket_id = t.id))
        order by (t.statut = 'regle'), (t.urgence = 'bloquant') desc, t.maj_le)
      from (select * from support_tickets where statut <> 'regle' or maj_le > now() - interval '30 days') t join etablissements e on e.owner_id = t.owner_id), '[]'::json));
end $$;

create or replace function public.console_repondre(p_ticket uuid, p_message text, p_statut text default 'attente_client') returns void
language plpgsql security definer set search_path = public as $$
declare o uuid;
begin
  perform public.console_verifier();
  if p_statut not in ('en_cours', 'attente_client', 'regle') then raise exception 'Statut inconnu.'; end if;
  update support_tickets set statut = p_statut, maj_le = now() where id = p_ticket returning owner_id into o;
  if o is null then raise exception 'Demande introuvable.'; end if;
  if coalesce(trim(p_message), '') <> '' then
    insert into support_messages (ticket_id, auteur, texte) values (p_ticket, 'support', trim(p_message));
    delete from support_messages where ticket_id = p_ticket and auteur = 'brouillon';
  end if;
  insert into support_journal (owner_id, acteur, action, detail) values (o, auth.uid(), 'reponse', p_statut);
end $$;

-- Dépannage : seulement si le client l'a autorisé, et chaque passage est inscrit (le client le voit)
create or replace function public.console_diagnostic(p_client uuid) returns json
language plpgsql security definer set search_path = public as $$
begin
  perform public.console_verifier();
  if not exists (select 1 from support_acces where owner_id = p_client and retire_le is null and expire_le > now()) then
    raise exception 'Le client n''a pas autorisé le dépannage (Réglages › Aide › Autoriser le dépannage).'; end if;
  insert into support_journal (owner_id, acteur, action) values (p_client, auth.uid(), 'diagnostic');
  return json_build_object(
    'reglages', (select json_build_object('nom', r.nom_etablissement, 'creneaux', r.creneaux, 'pauses', r.pauses_staff) from reglages r where r.owner_id = p_client),
    'equipe', coalesce((select json_agg(json_build_object('prenom', x.first_name, 'niveau', x.access_level, 'actif', x.active, 'compte', x.user_id is not null, 'code_pointeuse', x.pin_defini) order by x.first_name)
      from employees x where x.owner_id = p_client), '[]'::json),
    'semaine', coalesce((select json_agg(json_build_object('jour', s.day, 'debut', s.start_time, 'fin', s.end_time, 'prenom', x.first_name) order by s.day, s.start_time)
      from shifts s join employees x on x.id = s.employee_id where s.owner_id = p_client and s.day between current_date - 3 and current_date + 10), '[]'::json),
    'pointages_7j', (select count(*) from pointages where owner_id = p_client and day > current_date - 7),
    'pointages_sans_fin', (select count(*) from pointages where owner_id = p_client and day < current_date and end_at is null),
    'demandes_en_attente', (select count(*) from requests where owner_id = p_client and status = 'attente'));
end $$;

create or replace function public.console_abonnement(p_client uuid, p_action text, p_valeur text default '') returns text
language plpgsql security definer set search_path = public as $$
declare e etablissements;
begin
  perform public.console_verifier();
  select * into e from etablissements where owner_id = p_client and statut <> 'interne' for update;
  if e.owner_id is null then raise exception 'Client introuvable.'; end if;
  if p_action = 'prolonger_essai' then
    if e.statut <> 'essai' then raise exception 'Pas d''essai en cours.'; end if;
    if p_valeur !~ '^\d{1,2}$' or p_valeur::int not between 1 and 60 then raise exception 'De 1 à 60 jours.'; end if;
    update etablissements set essai_jusqu = greatest(coalesce(essai_jusqu, current_date), current_date) + p_valeur::int where owner_id = p_client;
  elsif p_action = 'suspendre' then update etablissements set statut = 'suspendu' where owner_id = p_client;
  elsif p_action = 'reactiver' then
    if e.statut not in ('suspendu', 'resilie') then raise exception 'Ce compte est déjà ouvert.'; end if;
    update etablissements set statut = case when coalesce(actif_jusqu, '-infinity') >= current_date then 'actif' else 'essai' end where owner_id = p_client;
  else raise exception 'Action inconnue.'; end if;
  insert into support_journal (owner_id, acteur, action, detail) values (p_client, auth.uid(), p_action, left(p_valeur, 40));
  return 'Fait.';
end $$;

-- ------------------------------------------------------------------ Droits
revoke all on function public.module_ok(uuid, text), public.suite_paiement(text, text, uuid, text[], text, date), public.suite_arret(text, boolean),
  public.editeur_ajouter(text), public.console_verifier(), public.support_journal_fige() from public, anon, authenticated;
grant select on public.etablissements, public.suite_abonnements to service_role;
grant execute on function public.suite_paiement(text, text, uuid, text[], text, date), public.suite_arret(text, boolean) to service_role;
revoke all on function public.mes_modules(), public.support_ouvrir(text, text, text, text, jsonb), public.support_mes_demandes(), public.support_repondre(uuid, text),
  public.support_acces_ouvrir(int), public.support_acces_retirer(), public.console_moi(), public.console_tableau(), public.console_repondre(uuid, text, text),
  public.console_diagnostic(uuid), public.console_abonnement(uuid, text, text) from public, anon;
grant execute on function public.mes_modules(), public.support_ouvrir(text, text, text, text, jsonb), public.support_mes_demandes(), public.support_repondre(uuid, text),
  public.support_acces_ouvrir(int), public.support_acces_retirer(), public.console_moi(), public.console_tableau(), public.console_repondre(uuid, text, text),
  public.console_diagnostic(uuid), public.console_abonnement(uuid, text, text) to authenticated;

select 'Schedule v30 installée : modules de la suite, paiements, aide et console' as resultat;
