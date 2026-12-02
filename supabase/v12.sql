-- Schedule v12 : registre unique du personnel (L1221-13, D1221-23 et suivants) et aide à la DPAE (R1221-1).
-- Administrateurs uniquement. Ré-exécutable sans risque.

-- ------------------------------------------------------------ Employeur (mentions de la DPAE)
create table if not exists public.employeur (
  owner_id uuid primary key default public.mon_etablissement() references auth.users(id) on delete cascade,
  raison_sociale text not null default '' check (char_length(raison_sociale) <= 120),
  siret text not null default '' check (siret ~ '^([0-9]{14})?$'),
  code_ape text not null default '' check (char_length(code_ape) <= 6),
  adresse text not null default '' check (char_length(adresse) <= 200),
  sante_travail text not null default '' check (char_length(sante_travail) <= 160),
  updated_at timestamptz not null default now()
);
alter table public.employeur enable row level security;
grant select, insert, update on public.employeur to authenticated, service_role;
revoke all on public.employeur from anon;
drop policy if exists "employeur_admin" on public.employeur;
create policy "employeur_admin" on public.employeur for all to authenticated
  using (owner_id = public.mon_etablissement() and public.est_admin())
  with check (owner_id = public.mon_etablissement() and public.est_admin());

-- ------------------------------------------------------------ Registre : une ligne par embauche
-- Les mentions ne sont jamais effacées : pas de droit de suppression, et chaque modification est historisée.
create table if not exists public.registre (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default public.mon_etablissement() references auth.users(id) on delete cascade,
  employee_id uuid references public.employees(id) on delete set null,   -- la fiche reste si le salarié est supprimé
  categorie text not null default 'salarie' check (categorie in ('salarie', 'stagiaire')),
  nom text not null check (char_length(nom) between 1 and 80),           -- nom de naissance
  nom_usage text not null default '' check (char_length(nom_usage) <= 80),
  prenoms text not null check (char_length(prenoms) between 1 and 120),
  sexe text not null default '' check (sexe in ('', 'F', 'M')),
  date_naissance date,
  commune_naissance text not null default '' check (char_length(commune_naissance) <= 80),
  dep_naissance text not null default '' check (char_length(dep_naissance) <= 3),
  pays_naissance text not null default 'France' check (char_length(pays_naissance) <= 60),
  nationalite text not null default '' check (char_length(nationalite) <= 60),
  nir text not null default '' check (nir ~ '^([1-8][0-9]{2}[0-9]{2}([0-9]{2}|2A|2B)[0-9]{6}[0-9]{2})?$'),
  emploi text not null default '' check (char_length(emploi) <= 80),
  qualification text not null default '' check (char_length(qualification) <= 80),
  type_contrat text not null default 'CDI' check (type_contrat in ('CDI', 'CDD', 'CDD_usage', 'apprentissage', 'professionnalisation', 'stage')),
  temps_partiel boolean not null default false,
  date_entree date not null,
  heure_embauche time,
  date_fin_prevue date,
  periode_essai text not null default '' check (char_length(periode_essai) <= 60),
  date_sortie date,
  titre_type text not null default '' check (char_length(titre_type) <= 80),       -- travailleurs étrangers (8°)
  titre_numero text not null default '' check (char_length(titre_numero) <= 40),
  titre_expiration date,
  autorisation_date date,                                                          -- 7°, si une autorisation est requise
  tuteur text not null default '' check (char_length(tuteur) <= 120),             -- stagiaires (D1221-23-1)
  lieu_presence text not null default '' check (char_length(lieu_presence) <= 120),
  dpae_date date,
  dpae_reference text not null default '' check (char_length(dpae_reference) <= 60),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (date_sortie is null or date_sortie >= date_entree)
);
create index if not exists registre_owner_entree on public.registre (owner_id, categorie, date_entree, created_at);
alter table public.registre enable row level security;
revoke all on public.registre from anon, authenticated;
grant select, insert, update on public.registre to authenticated;
grant select, insert, update, delete on public.registre to service_role;
drop policy if exists "registre_admin" on public.registre;
create policy "registre_admin" on public.registre for all to authenticated
  using (owner_id = public.mon_etablissement() and public.est_admin())
  with check (owner_id = public.mon_etablissement() and public.est_admin()
    and (employee_id is null or exists (select 1 from public.employees e where e.id = employee_id and e.owner_id = public.mon_etablissement())));

-- ------------------------------------------------------------ Historique des mentions rectifiées
create table if not exists public.registre_historique (
  id bigint generated always as identity primary key,
  registre_id uuid not null references public.registre(id) on delete cascade,
  owner_id uuid not null,
  modifie_le timestamptz not null default now(),
  modifie_par uuid,
  avant jsonb not null,
  apres jsonb not null
);
alter table public.registre_historique enable row level security;
revoke all on public.registre_historique from anon, authenticated;
grant select on public.registre_historique to authenticated;
grant select, insert, delete on public.registre_historique to service_role;
drop policy if exists "registre_historique_admin" on public.registre_historique;
create policy "registre_historique_admin" on public.registre_historique for select to authenticated
  using (owner_id = public.mon_etablissement() and public.est_admin());

create or replace function public.registre_historiser() returns trigger
language plpgsql security definer set search_path = public as $$
declare a jsonb; b jsonb; k text; diff_a jsonb := '{}'; diff_b jsonb := '{}';
begin
  new.updated_at := now();
  new.owner_id := old.owner_id;     -- une ligne ne change jamais d'établissement
  new.created_at := old.created_at;
  a := to_jsonb(old) - 'updated_at'; b := to_jsonb(new) - 'updated_at';
  for k in select jsonb_object_keys(a) loop
    if a -> k is distinct from b -> k then diff_a := diff_a || jsonb_build_object(k, a -> k); diff_b := diff_b || jsonb_build_object(k, b -> k); end if;
  end loop;
  if diff_a <> '{}' then
    insert into registre_historique (registre_id, owner_id, modifie_par, avant, apres) values (old.id, old.owner_id, auth.uid(), diff_a, diff_b);
  end if;
  return new;
end $$;
drop trigger if exists registre_historique_maj on public.registre;
create trigger registre_historique_maj before update on public.registre
  for each row execute function public.registre_historiser();
