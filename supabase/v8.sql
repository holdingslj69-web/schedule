-- Schedule v8 : calendrier des jours fériés chômés de l'établissement, par année. Ré-exécutable sans risque.

create table if not exists public.feries_annee (
  owner_id uuid not null default public.mon_etablissement() references auth.users(id) on delete cascade,
  annee int not null check (annee between 2020 and 2100),
  chomes date[] not null default '{}',
  valide_le timestamptz,
  memo_envoye_le timestamptz,
  updated_at timestamptz not null default now(),
  primary key (owner_id, annee)
);
alter table public.feries_annee enable row level security;
grant select, insert, update, delete on public.feries_annee to authenticated, service_role;
revoke all on public.feries_annee from anon;

drop policy if exists "feries_lecture" on public.feries_annee;
create policy "feries_lecture" on public.feries_annee for select to authenticated
  using (owner_id = public.mon_etablissement() and public.peut_gerer());
drop policy if exists "feries_ecriture" on public.feries_annee;
create policy "feries_ecriture" on public.feries_annee for all to authenticated
  using (owner_id = public.mon_etablissement() and public.est_admin())
  with check (owner_id = public.mon_etablissement() and public.est_admin());

-- Salariés : jours fériés chômés validés de leur établissement
create or replace function public.feries_publies(p_annee int) returns json
language sql stable security definer set search_path = public as $$
  select json_build_object('annee', f.annee, 'chomes', f.chomes, 'valide_le', f.valide_le)
  from feries_annee f
  where f.owner_id = (select owner_id from employees where user_id = auth.uid() and active limit 1)
    and f.annee = p_annee and f.valide_le is not null;
$$;
revoke all on function public.feries_publies(int) from public, anon;
grant execute on function public.feries_publies(int) to authenticated;
