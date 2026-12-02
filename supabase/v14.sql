-- Schedule v14 : coffre-fort des fiches de paie.
-- Fiches déposées par un administrateur, consultables par le salarié concerné uniquement.
-- Jamais supprimées : la loi impose de garantir au salarié leur disponibilité 50 ans ou jusqu'à ses 75 ans (art. D3243-8 C. trav.).
-- Ré-exécutable sans risque.

-- ------------------------------------------------------------ Choix du salarié (papier) et remise au départ
alter table public.employees add column if not exists bulletin_papier boolean not null default false;
alter table public.employees add column if not exists bulletin_papier_le timestamptz;
alter table public.employees add column if not exists bulletins_remis_le timestamptz;

-- ------------------------------------------------------------ Fiches de paie
create table if not exists public.bulletins (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default public.mon_etablissement() references auth.users(id) on delete cascade,
  employee_id uuid references public.employees(id) on delete set null,   -- la fiche reste si la fiche salarié est supprimée
  salarie_nom text not null check (char_length(salarie_nom) between 1 and 140),
  periode text not null check (periode ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  chemin text not null check (char_length(chemin) <= 300),
  depose_le timestamptz not null default now(),
  vu_le timestamptz
);
create index if not exists bulletins_emp on public.bulletins (owner_id, employee_id, periode);
alter table public.bulletins enable row level security;
revoke all on public.bulletins from anon, authenticated;
grant select, insert on public.bulletins to authenticated;
grant select, insert, update, delete on public.bulletins to service_role;
drop policy if exists "bulletins_admin" on public.bulletins;
create policy "bulletins_admin" on public.bulletins for all to authenticated
  using (owner_id = public.mon_etablissement() and public.est_admin())
  with check (owner_id = public.mon_etablissement() and public.est_admin()
    and exists (select 1 from public.employees e where e.id = employee_id and e.owner_id = public.mon_etablissement()));

-- ------------------------------------------------------------ Côté salarié (fonctions, jamais d'accès direct aux tables)
create or replace function public.mes_bulletins() returns json
language plpgsql stable security definer set search_path = public as $$
declare e employees;
begin
  e := mon_employe();
  if e.id is null then return null; end if;
  return json_build_object('papier', e.bulletin_papier, 'papier_le', e.bulletin_papier_le, 'fiches',
    (select coalesce(json_agg(json_build_object('id', b.id, 'periode', b.periode, 'chemin', b.chemin, 'depose_le', b.depose_le, 'vu_le', b.vu_le)
          order by b.periode desc, b.depose_le desc), '[]'::json)
     from bulletins b where b.employee_id = e.id and b.owner_id = e.owner_id));
end $$;

create or replace function public.bulletin_vu(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare e employees;
begin
  e := mon_employe();
  if e.id is null then raise exception 'Accès refusé'; end if;
  update bulletins set vu_le = coalesce(vu_le, now()) where id = p_id and employee_id = e.id;
end $$;

-- Le salarié peut refuser le format électronique à tout moment (art. L3243-2 C. trav.) : la date est enregistrée
create or replace function public.choix_bulletin_papier(p_papier boolean) returns void
language plpgsql security definer set search_path = public as $$
declare e employees;
begin
  e := mon_employe();
  if e.id is null then raise exception 'Accès refusé'; end if;
  update employees set bulletin_papier = p_papier, bulletin_papier_le = now() where id = e.id;
end $$;

revoke all on function public.mes_bulletins(), public.bulletin_vu(uuid), public.choix_bulletin_papier(boolean) from public, anon;
grant execute on function public.mes_bulletins(), public.bulletin_vu(uuid), public.choix_bulletin_papier(boolean) to authenticated;

-- Les administrateurs voient ces colonnes dans la fiche salarié
grant select (bulletin_papier, bulletin_papier_le, bulletins_remis_le) on public.employees to authenticated;

-- ------------------------------------------------------------ Stockage privé : chemin = <id du salarié>/<fichier>
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('bulletins', 'bulletins', false, 5242880, array['application/pdf'])
on conflict (id) do update set public = false, file_size_limit = 5242880, allowed_mime_types = array['application/pdf'];

create or replace function public.acces_bulletin(p_nom text, p_ecriture boolean) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare eid uuid; e employees;
begin
  begin eid := split_part(p_nom, '/', 1)::uuid; exception when others then return false; end;
  if public.est_admin() and exists (select 1 from employees x where x.id = eid and x.owner_id = public.mon_etablissement()) then return true; end if;
  if p_ecriture then return false; end if;
  e := mon_employe();
  return e.id is not null and e.id = eid;
end $$;
revoke all on function public.acces_bulletin(text, boolean) from public, anon;
grant execute on function public.acces_bulletin(text, boolean) to authenticated;

drop policy if exists "bulletins_fichier_lecture" on storage.objects;
create policy "bulletins_fichier_lecture" on storage.objects for select to authenticated
  using (bucket_id = 'bulletins' and public.acces_bulletin(name, false));
drop policy if exists "bulletins_fichier_depot" on storage.objects;
create policy "bulletins_fichier_depot" on storage.objects for insert to authenticated
  with check (bucket_id = 'bulletins' and public.acces_bulletin(name, true));
-- Pas de suppression : conservation légale.
