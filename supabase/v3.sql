-- Schedule v3 : salaires et masse salariale. Ré-exécutable sans risque.

alter table public.employees add column if not exists salaire_brut numeric(8,2) not null default 0;
alter table public.employees add column if not exists taux_horaire numeric(6,2) not null default 0;
do $$ begin
  alter table public.employees add constraint employees_salaire_positif check (salaire_brut >= 0 and taux_horaire >= 0);
exception when duplicate_object then null; end $$;

-- Réglages du gérant (taux de charges patronales estimé)
create table if not exists public.reglages (
  owner_id uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  taux_charges numeric(5,2) not null default 30 check (taux_charges between 0 and 80),
  updated_at timestamptz not null default now()
);
grant select, insert, update on public.reglages to authenticated;
revoke all on public.reglages from anon;
alter table public.reglages enable row level security;
drop policy if exists "reglages_proprietaire" on public.reglages;
create policy "reglages_proprietaire" on public.reglages for all to authenticated
  using (owner_id = auth.uid() and not public.est_salarie())
  with check (owner_id = auth.uid() and not public.est_salarie());
-- Les salaires ne sont jamais exposés aux salariés : leurs fonctions (mon_profil, planning_equipe)
-- ne renvoient pas ces colonnes, et ils n'ont pas accès à la table employees.
