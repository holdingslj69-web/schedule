-- Schedule v7 : niveaux d'accès (employé / manager / administrateur), intitulés de poste,
-- salaires séparés (visibles par les administrateurs uniquement). Ré-exécutable sans risque.

-- ------------------------------------------------------------ Nouvelles colonnes
alter table public.employees add column if not exists access_level text not null default 'employe';
alter table public.employees drop constraint if exists employees_access_level_check;
alter table public.employees add constraint employees_access_level_check check (access_level in ('employe', 'manager', 'admin'));
alter table public.employees add column if not exists poste text not null default '';
alter table public.employees drop constraint if exists employees_poste_longueur;
alter table public.employees add constraint employees_poste_longueur check (char_length(poste) <= 40);

-- ------------------------------------------------------------ Qui est connecté, et avec quels droits ?
-- Propriétaire = compte gérant qui n'est pas un compte salarié (créé par la fonction serveur).
create or replace function public.mon_niveau() returns text
language plpgsql stable security definer set search_path = public, auth as $$
declare e employees; meta jsonb;
begin
  if auth.uid() is null then return 'aucun'; end if;
  select * into e from employees where user_id = auth.uid() limit 1;
  if e.id is not null then return case when e.active then e.access_level else 'aucun' end; end if;
  select raw_user_meta_data into meta from auth.users where id = auth.uid();
  if meta ? 'employee_id' then return 'aucun'; end if;  -- ancien compte salarié dont la fiche a été supprimée
  return 'proprietaire';
end $$;

create or replace function public.mon_etablissement() returns uuid
language sql stable security definer set search_path = public as $$
  select coalesce((select owner_id from employees where user_id = auth.uid() and active limit 1),
    case when public.mon_niveau() = 'proprietaire' then auth.uid() end);
$$;

create or replace function public.peut_gerer() returns boolean language sql stable as $$
  select public.mon_niveau() in ('proprietaire', 'admin', 'manager');
$$;
create or replace function public.est_admin() returns boolean language sql stable as $$
  select public.mon_niveau() in ('proprietaire', 'admin');
$$;
create or replace function public.mon_employe_id() returns uuid language sql stable security definer set search_path = public as $$
  select id from employees where user_id = auth.uid() limit 1;
$$;

-- Les nouvelles lignes appartiennent à l'établissement de la personne connectée
alter table public.employees alter column owner_id set default public.mon_etablissement();
alter table public.shifts alter column owner_id set default public.mon_etablissement();
alter table public.published_weeks alter column owner_id set default public.mon_etablissement();
alter table public.requests alter column owner_id set default public.mon_etablissement();
alter table public.pointages alter column owner_id set default public.mon_etablissement();
alter table public.pointeuses alter column owner_id set default public.mon_etablissement();
alter table public.reglages alter column owner_id set default public.mon_etablissement();

-- ------------------------------------------------------------ Salaires : table à part, administrateurs uniquement
create table if not exists public.salaires (
  employee_id uuid primary key references public.employees(id) on delete cascade,
  owner_id uuid not null default public.mon_etablissement() references auth.users(id) on delete cascade,
  salaire_brut numeric(8,2) not null default 0 check (salaire_brut >= 0),
  taux_horaire numeric(6,2) not null default 0 check (taux_horaire >= 0),
  updated_at timestamptz not null default now()
);
insert into public.salaires (employee_id, owner_id, salaire_brut, taux_horaire)
  select id, owner_id, salaire_brut, taux_horaire from public.employees where salaire_brut > 0 or taux_horaire > 0
  on conflict (employee_id) do nothing;
update public.employees set salaire_brut = 0, taux_horaire = 0 where salaire_brut > 0 or taux_horaire > 0;
alter table public.salaires enable row level security;
grant select, insert, update, delete on public.salaires to authenticated, service_role;
revoke all on public.salaires from anon;

-- Les empreintes de codes ne sont jamais lisibles depuis l'appli
revoke select on public.employees from authenticated;
grant select (id, owner_id, first_name, last_name, role, poste, contract, weekly_hours, is_minor, phone, color, active,
  login, conges_solde, cp_reference, date_entree, user_id, code_expires, pin_defini, access_level, created_at,
  salaire_brut, taux_horaire) on public.employees to authenticated;

-- ------------------------------------------------------------ Règles d'accès
drop policy if exists "employees_proprietaire" on public.employees;
drop policy if exists "employees_lecture" on public.employees;
drop policy if exists "employees_ecriture" on public.employees;
create policy "employees_lecture" on public.employees for select to authenticated
  using (owner_id = public.mon_etablissement() and public.peut_gerer());
create policy "employees_ecriture" on public.employees for all to authenticated
  using (owner_id = public.mon_etablissement() and public.est_admin())
  with check (owner_id = public.mon_etablissement() and public.est_admin());

drop policy if exists "salaires_admin" on public.salaires;
create policy "salaires_admin" on public.salaires for all to authenticated
  using (owner_id = public.mon_etablissement() and public.est_admin())
  with check (owner_id = public.mon_etablissement() and public.est_admin()
    and exists (select 1 from public.employees e where e.id = employee_id and e.owner_id = public.mon_etablissement()));

drop policy if exists "shifts_proprietaire" on public.shifts;
create policy "shifts_proprietaire" on public.shifts for all to authenticated
  using (owner_id = public.mon_etablissement() and public.peut_gerer())
  with check (owner_id = public.mon_etablissement() and public.peut_gerer()
    and exists (select 1 from public.employees e where e.id = employee_id and e.owner_id = public.mon_etablissement()));

drop policy if exists "published_proprietaire" on public.published_weeks;
create policy "published_proprietaire" on public.published_weeks for all to authenticated
  using (owner_id = public.mon_etablissement() and public.peut_gerer())
  with check (owner_id = public.mon_etablissement() and public.peut_gerer());

-- Un manager ne traite pas ses propres demandes ni ses propres pointages
drop policy if exists "requests_proprietaire" on public.requests;
create policy "requests_proprietaire" on public.requests for all to authenticated
  using (owner_id = public.mon_etablissement() and public.peut_gerer() and employee_id is distinct from public.mon_employe_id())
  with check (owner_id = public.mon_etablissement() and public.peut_gerer() and employee_id is distinct from public.mon_employe_id()
    and exists (select 1 from public.employees e where e.id = employee_id and e.owner_id = public.mon_etablissement()));

drop policy if exists "pointages_proprietaire" on public.pointages;
create policy "pointages_proprietaire" on public.pointages for all to authenticated
  using (owner_id = public.mon_etablissement() and public.peut_gerer() and employee_id is distinct from public.mon_employe_id())
  with check (owner_id = public.mon_etablissement() and public.peut_gerer() and employee_id is distinct from public.mon_employe_id()
    and exists (select 1 from public.employees e where e.id = employee_id and e.owner_id = public.mon_etablissement()));

drop policy if exists "pointeuses_proprietaire" on public.pointeuses;
create policy "pointeuses_proprietaire" on public.pointeuses for all to authenticated
  using (owner_id = public.mon_etablissement() and public.est_admin())
  with check (owner_id = public.mon_etablissement() and public.est_admin());

drop policy if exists "reglages_proprietaire" on public.reglages;
drop policy if exists "reglages_lecture" on public.reglages;
drop policy if exists "reglages_ecriture" on public.reglages;
create policy "reglages_lecture" on public.reglages for select to authenticated
  using (owner_id = public.mon_etablissement() and public.peut_gerer());
create policy "reglages_ecriture" on public.reglages for all to authenticated
  using (owner_id = public.mon_etablissement() and public.est_admin())
  with check (owner_id = public.mon_etablissement() and public.est_admin());

-- ------------------------------------------------------------ Fonctions mises à jour
create or replace function public.est_salarie() returns boolean
language sql stable security definer set search_path = public as $$
  select public.mon_niveau() <> 'proprietaire';
$$;

create or replace function public.mon_profil() returns json
language plpgsql stable security definer set search_path = public as $$
declare e employees; niv text := public.mon_niveau();
begin
  if auth.uid() is null then return null; end if;
  if niv = 'proprietaire' then return json_build_object('role', 'gerant', 'niveau', 'proprietaire'); end if;
  select * into e from employees where user_id = auth.uid() limit 1;
  if e.id is null or not e.active then return json_build_object('role', 'inactif'); end if;
  return json_build_object('role', 'salarie', 'niveau', e.access_level, 'employe', json_build_object(
    'id', e.id, 'prenom', e.first_name, 'nom', e.last_name, 'poste', e.role, 'intitule', e.poste, 'contrat', e.contract,
    'heures', e.weekly_hours, 'mineur', e.is_minor, 'couleur', e.color, 'login', e.login, 'niveau', e.access_level,
    'code_pointeuse', e.pin_hash is not null, 'cp', cp_compteur(e.id), 'conges_solde', (cp_compteur(e.id) ->> 'solde')::numeric));
end $$;

create or replace function public.planning_equipe(p_from date, p_to date) returns json
language plpgsql stable security definer set search_path = public as $$
declare e employees;
begin
  e := mon_employe();
  if e.id is null or p_to < p_from or p_to - p_from > 62 then return null; end if;
  return json_build_object(
    'semaines', (select coalesce(json_agg(json_build_object('week_start', week_start, 'published_at', published_at)), '[]'::json)
                 from published_weeks where owner_id = e.owner_id and week_start between p_from - 6 and p_to),
    'shifts', (select coalesce(json_agg(json_build_object(
                 'prenom', e2.first_name, 'poste', coalesce(nullif(e2.poste, ''), e2.role), 'couleur', e2.color, 'day', s.day,
                 'start', s.start_time, 'end', s.end_time, 'pause', s.break_minutes,
                 'note', case when s.employee_id = e.id then s.note else '' end,
                 'moi', s.employee_id = e.id) order by s.day, s.start_time), '[]'::json)
               from shifts s
               join employees e2 on e2.id = s.employee_id
               join published_weeks pw on pw.owner_id = e.owner_id and s.day between pw.week_start and pw.week_start + 6
               where s.owner_id = e.owner_id and s.day between p_from and p_to),
    'absences', (select coalesce(json_agg(json_build_object(
                 'prenom', e2.first_name, 'moi', r.employee_id = e.id,
                 'type', case when r.employee_id = e.id then r.type else 'absent' end,
                 'date_from', r.date_from, 'date_to', r.date_to)), '[]'::json)
               from requests r join employees e2 on e2.id = r.employee_id
               where r.owner_id = e.owner_id and r.status = 'acceptee' and r.date_to >= p_from and r.date_from <= p_to));
end $$;

create or replace function public.generer_code(p_employee uuid) returns text
language plpgsql security definer set search_path = public, extensions as $$
declare alphabet text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; code text := ''; b bytea := gen_random_bytes(8); i int;
begin
  if not public.est_admin() or not exists (select 1 from employees where id = p_employee and owner_id = public.mon_etablissement()) then
    raise exception 'Accès refusé.';
  end if;
  for i in 0..7 loop code := code || substr(alphabet, (get_byte(b, i) % 32) + 1, 1); end loop;
  update employees set code_hash = crypt(code, gen_salt('bf')), code_expires = now() + interval '7 days', code_tries = 0 where id = p_employee;
  return code;
end $$;

create or replace function public.effacer_code_pointeuse(p_employee uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.peut_gerer() or not exists (select 1 from employees where id = p_employee and owner_id = public.mon_etablissement()) then
    raise exception 'Accès refusé.';
  end if;
  update employees set pin_hash = null, pin_tries = 0, pin_bloque_jusqu = null where id = p_employee;
end $$;

create or replace function public.creer_pointeuse(p_nom text) returns text
language plpgsql security definer set search_path = public, extensions as $$
declare jeton text := encode(gen_random_bytes(24), 'hex');
begin
  if not public.est_admin() then raise exception 'Accès refusé.'; end if;
  insert into pointeuses (owner_id, nom, token_hash)
  values (public.mon_etablissement(), left(coalesce(nullif(trim(p_nom), ''), 'Tablette'), 40), encode(digest(jeton, 'sha256'), 'hex'));
  return jeton;
end $$;

create or replace function public.compteurs_cp() returns json
language sql stable security definer set search_path = public as $$
  select coalesce(json_object_agg(id, cp_compteur(id)), '{}'::json) from employees
  where owner_id = public.mon_etablissement() and public.peut_gerer();
$$;

create or replace function public.acces_justificatif(p_nom text) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare rid uuid;
begin
  begin rid := split_part(p_nom, '/', 1)::uuid; exception when others then return false; end;
  return exists (select 1 from requests r where r.id = rid
    and ((r.owner_id = public.mon_etablissement() and public.peut_gerer()) or r.employee_id = public.mon_employe_id()));
end $$;

revoke all on function public.mon_niveau(), public.mon_etablissement(), public.mon_employe_id() from public, anon;
grant execute on function public.mon_niveau(), public.mon_etablissement(), public.mon_employe_id(), public.peut_gerer(), public.est_admin() to authenticated, service_role;
grant select, insert, update, delete on all tables in schema public to service_role;
