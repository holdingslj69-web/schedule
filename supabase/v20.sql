-- Schedule v20 : mutuelle d'entreprise (complémentaire santé obligatoire) et préparation de la paie.
-- Administrateurs uniquement. Ré-exécutable sans risque.
--
-- Rappels légaux :
--  · tout employeur privé doit proposer une complémentaire santé collective à tous ses salariés,
--    financée au moins à 50 % par l'employeur (C. sécu. soc. L911-7) ; régime frais de santé de la convention HCR ;
--  · dispenses d'affiliation à la demande écrite du salarié, avec justificatif (L911-7-1, D911-2, D911-5) ;
--  · CDD ou contrat de mission courts : « versement santé » possible à la place (L911-7-1, D911-8).

-- ------------------------------------------------------------ Contrat de l'établissement
create table if not exists public.mutuelle (
  owner_id uuid primary key default public.mon_etablissement() references auth.users(id) on delete cascade,
  organisme text not null default '' check (char_length(organisme) <= 120),
  contrat text not null default '' check (char_length(contrat) <= 80),
  mode text not null default 'euros' check (mode in ('euros', 'pmss')),     -- montant fixe ou % du plafond de la Sécurité sociale
  pmss numeric(8,2) not null default 4005 check (pmss between 0 and 20000),
  cotisation_isole numeric(8,3) not null default 0 check (cotisation_isole between 0 and 2000),
  cotisation_famille numeric(8,3) not null default 0 check (cotisation_famille between 0 and 2000),
  part_employeur numeric(5,2) not null default 50 check (part_employeur between 50 and 100),
  employeur_famille boolean not null default false,                         -- l'employeur finance aussi l'option famille
  updated_at timestamptz not null default now()
);
alter table public.mutuelle enable row level security;
revoke all on public.mutuelle from anon, authenticated;
grant select, insert, update on public.mutuelle to authenticated;
grant all on public.mutuelle to service_role;
drop policy if exists "mutuelle_admin" on public.mutuelle;
create policy "mutuelle_admin" on public.mutuelle for all to authenticated
  using (owner_id = public.mon_etablissement() and public.est_admin())
  with check (owner_id = public.mon_etablissement() and public.est_admin());

-- ------------------------------------------------------------ Situation de chaque salarié
create table if not exists public.mutuelle_salaries (
  employee_id uuid primary key references public.employees(id) on delete cascade,
  owner_id uuid not null default public.mon_etablissement() references auth.users(id) on delete cascade,
  statut text not null default 'a_definir' check (statut in ('a_definir', 'isole', 'famille', 'dispense', 'versement_sante')),
  motif text not null default '' check (motif in ('', 'cdd_court', 'cdd_long_individuel', 'temps_partiel_10', 'c2s', 'contrat_individuel',
                                                   'ayant_droit', 'autre_employeur', 'presence_avant_mise_en_place')),
  demande_le date,          -- date de la demande écrite de dispense
  justificatif_le date,     -- date du dernier justificatif reçu
  fin date,                 -- fin de la dispense (échéance du contrat individuel, fin du CDD…)
  updated_at timestamptz not null default now(),
  check (statut = 'dispense' or motif = '')
);
alter table public.mutuelle_salaries enable row level security;
revoke all on public.mutuelle_salaries from anon, authenticated;
grant select, insert, update, delete on public.mutuelle_salaries to authenticated;
grant all on public.mutuelle_salaries to service_role;
drop policy if exists "mutuelle_salaries_admin" on public.mutuelle_salaries;
create policy "mutuelle_salaries_admin" on public.mutuelle_salaries for all to authenticated
  using (owner_id = public.mon_etablissement() and public.est_admin())
  with check (owner_id = public.mon_etablissement() and public.est_admin()
    and exists (select 1 from public.employees e where e.id = employee_id and e.owner_id = public.mon_etablissement()));
