-- =====================================================================
-- Schedule v22 : dossier du salarié (documents d'embauche et de départ) — à exécuter après v21.sql, ré-exécutable
--  - une ligne par document et par salarié : à faire, imprimé, signé / remis, ou non concerné, avec les dates ;
--  - le scan du document signé peut être déposé (stockage privé « dossiers », réservé au gérant et aux administrateurs) ;
--  - le dossier d'embauche et le dossier de départ sont « validés » quand tout est en ordre ; valider le départ
--    archive le salarié (il ne peut plus se connecter ; ses documents et son registre sont conservés).
-- Rien n'est supprimé : les documents restent même si la fiche du salarié est retirée (conservation 5 ans après le départ).
-- =====================================================================

create table if not exists public.dossier_documents (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default public.mon_etablissement() references auth.users(id) on delete cascade,
  employee_id uuid references public.employees(id) on delete set null,
  salarie text not null default '' check (char_length(salarie) <= 120),     -- nom gardé si la fiche est retirée
  code text not null check (code ~ '^[a-z_]{2,30}$'),
  phase text not null default 'embauche' check (phase in ('embauche', 'depart')),
  statut text not null default 'a_faire' check (statut in ('a_faire', 'imprime', 'signe', 'non_concerne')),
  imprime_le timestamptz,
  signe_le date,
  fichier text,                 -- chemin dans le stockage « dossiers »
  fichier_nom text,
  note text not null default '' check (char_length(note) <= 300),
  maj_le timestamptz not null default now(),
  maj_par text not null default '',
  unique (employee_id, code)
);
create index if not exists dossier_documents_owner on public.dossier_documents (owner_id, employee_id);
alter table public.dossier_documents enable row level security;
revoke all on public.dossier_documents from anon, authenticated;
grant select, insert, update on public.dossier_documents to authenticated;
drop policy if exists dossier_documents_admin on public.dossier_documents;
create policy dossier_documents_admin on public.dossier_documents for all to authenticated
  using (owner_id = public.mon_etablissement() and public.est_admin())
  with check (owner_id = public.mon_etablissement() and public.est_admin());

-- État du dossier par salarié : embauche validée, départ validé (= salarié archivé)
create table if not exists public.dossier_salaries (
  employee_id uuid primary key references public.employees(id) on delete cascade,
  owner_id uuid not null default public.mon_etablissement() references auth.users(id) on delete cascade,
  embauche_valide_le timestamptz,
  embauche_valide_par text not null default '',
  depart_valide_le timestamptz,
  depart_valide_par text not null default ''
);
alter table public.dossier_salaries enable row level security;
revoke all on public.dossier_salaries from anon, authenticated;
grant select on public.dossier_salaries to authenticated;
drop policy if exists dossier_salaries_admin on public.dossier_salaries;
create policy dossier_salaries_admin on public.dossier_salaries for select to authenticated
  using (owner_id = public.mon_etablissement() and public.est_admin());

-- Qui a fait la modification (affiché dans le dossier)
create or replace function public.dossier_auteur() returns text
language sql stable security definer set search_path = public as $$
  select coalesce((select trim(first_name || ' ' || left(coalesce(last_name, ''), 1)) from employees where user_id = auth.uid() limit 1), 'Gérant');
$$;
create or replace function public.dossier_documents_maj() returns trigger language plpgsql security definer set search_path = public as $$
begin
  new.maj_le := now(); new.maj_par := public.dossier_auteur();
  if new.employee_id is not null and coalesce(new.salarie, '') = '' then
    select trim(first_name || ' ' || coalesce(last_name, '')) into new.salarie from employees where id = new.employee_id;
  end if;
  return new;
end $$;
drop trigger if exists dossier_documents_maj on public.dossier_documents;
create trigger dossier_documents_maj before insert or update on public.dossier_documents for each row execute function public.dossier_documents_maj();

-- Valider le dossier d'embauche ou de départ ; le départ archive le salarié (compte désactivé, documents conservés)
create or replace function public.dossier_valider(p_employee uuid, p_phase text, p_oui boolean default true) returns json
language plpgsql security definer set search_path = public as $$
declare o uuid := public.mon_etablissement(); e employees; qui text := public.dossier_auteur();
begin
  if o is null or not public.est_admin() then raise exception 'Réservé au gérant et aux administrateurs.'; end if;
  select * into e from employees where id = p_employee and owner_id = o;
  if e.id is null then raise exception 'Salarié introuvable.'; end if;
  if p_phase not in ('embauche', 'depart') then raise exception 'Étape inconnue.'; end if;
  insert into dossier_salaries (employee_id, owner_id) values (e.id, o) on conflict (employee_id) do nothing;
  if p_phase = 'embauche' then
    update dossier_salaries set embauche_valide_le = case when p_oui then now() end, embauche_valide_par = case when p_oui then qui else '' end where employee_id = e.id;
  else
    update dossier_salaries set depart_valide_le = case when p_oui then now() end, depart_valide_par = case when p_oui then qui else '' end where employee_id = e.id;
    if p_oui then update employees set active = false where id = e.id; end if;   -- salarié archivé
  end if;
  return (select row_to_json(d) from dossier_salaries d where employee_id = e.id);
end $$;
revoke all on function public.dossier_valider(uuid, text, boolean), public.dossier_auteur(), public.dossier_documents_maj() from public, anon;
grant execute on function public.dossier_valider(uuid, text, boolean) to authenticated;

-- Stockage privé des documents signés (PDF ou photo, 10 Mo au plus) : dossiers/<établissement>/<salarié>/<fichier>
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('dossiers', 'dossiers', false, 10485760, array['application/pdf', 'image/jpeg', 'image/png', 'image/webp', 'image/heic'])
on conflict (id) do update set public = false, file_size_limit = 10485760;
create or replace function public.acces_dossier_fichier(p_nom text) returns boolean
language sql stable security definer set search_path = public as $$
  select public.est_admin() and public.mon_etablissement() is not null
    and split_part(coalesce(p_nom, ''), '/', 1) = public.mon_etablissement()::text;
$$;
revoke all on function public.acces_dossier_fichier(text) from public, anon;
grant execute on function public.acces_dossier_fichier(text) to authenticated;
drop policy if exists "dossiers_lecture" on storage.objects;
create policy "dossiers_lecture" on storage.objects for select to authenticated
  using (bucket_id = 'dossiers' and public.acces_dossier_fichier(name));
drop policy if exists "dossiers_depot" on storage.objects;
create policy "dossiers_depot" on storage.objects for insert to authenticated
  with check (bucket_id = 'dossiers' and public.acces_dossier_fichier(name));
-- Pas de suppression ni de remplacement : un nouveau scan s'ajoute sous un autre nom.

select 'Schedule v22 installée : dossier du salarié (documents d''embauche et de départ)' as resultat;
