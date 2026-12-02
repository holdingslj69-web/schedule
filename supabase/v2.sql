-- Schedule v2 : comptes salariés, demandes d'absence, pointage.
-- À exécuter après schema.sql (Supabase > SQL Editor > Run). Ré-exécutable sans risque.

create extension if not exists pgcrypto;

-- ------------------------------------------------------------ Salariés : compte et solde de congés
alter table public.employees add column if not exists user_id uuid unique references auth.users(id) on delete set null;
alter table public.employees add column if not exists login text unique;
alter table public.employees add column if not exists code_hash text;
alter table public.employees add column if not exists code_expires timestamptz;
alter table public.employees add column if not exists code_tries int not null default 0;
alter table public.employees add column if not exists conges_solde numeric(5,1) not null default 0;
do $$ begin
  alter table public.employees add constraint employees_login_format check (login is null or login ~ '^[a-z0-9][a-z0-9.-]{2,30}$');
exception when duplicate_object then null; end $$;

-- ------------------------------------------------------------ Demandes (congés, repos, soirée off, indisponibilité)
create table if not exists public.requests (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  employee_id uuid not null references public.employees(id) on delete cascade,
  type text not null check (type in ('conges', 'repos', 'soiree', 'indispo', 'autre')),
  date_from date not null,
  date_to date not null,
  motif text not null default '' check (char_length(motif) <= 300),
  status text not null default 'attente' check (status in ('attente', 'acceptee', 'refusee', 'annulee')),
  reponse text not null default '' check (char_length(reponse) <= 300),
  jours_decomptes numeric(5,1) not null default 0,
  created_at timestamptz not null default now(),
  decided_at timestamptz,
  check (date_to >= date_from and date_to - date_from <= 62)
);
create index if not exists requests_owner on public.requests (owner_id, date_from);

-- ------------------------------------------------------------ Pointages (heures réellement effectuées)
create table if not exists public.pointages (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  employee_id uuid not null references public.employees(id) on delete cascade,
  day date not null,
  start_at timestamptz not null,
  end_at timestamptz,
  pause int not null default 0 check (pause between 0 and 240),
  modifie_par_gerant boolean not null default false,
  created_at timestamptz not null default now(),
  check (end_at is null or end_at > start_at)
);
create index if not exists pointages_owner on public.pointages (owner_id, day);

-- ------------------------------------------------------------ Qui est connecté ?
create or replace function public.est_salarie() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from employees where user_id = auth.uid());
$$;

create or replace function public.mon_employe() returns public.employees
language sql stable security definer set search_path = public as $$
  select * from employees where user_id = auth.uid() and active limit 1;
$$;

-- ------------------------------------------------------------ Droits du gérant (un salarié n'accède jamais aux tables)
grant select, insert, update, delete on public.requests, public.pointages to authenticated;
revoke all on public.requests, public.pointages from anon;
alter table public.requests enable row level security;
alter table public.pointages enable row level security;

drop policy if exists "employees_proprietaire" on public.employees;
create policy "employees_proprietaire" on public.employees for all to authenticated
  using (owner_id = auth.uid() and not public.est_salarie())
  with check (owner_id = auth.uid() and not public.est_salarie());

drop policy if exists "shifts_proprietaire" on public.shifts;
create policy "shifts_proprietaire" on public.shifts for all to authenticated
  using (owner_id = auth.uid() and not public.est_salarie())
  with check (owner_id = auth.uid() and not public.est_salarie() and exists (
    select 1 from public.employees e where e.id = employee_id and e.owner_id = auth.uid()));

drop policy if exists "published_proprietaire" on public.published_weeks;
create policy "published_proprietaire" on public.published_weeks for all to authenticated
  using (owner_id = auth.uid() and not public.est_salarie())
  with check (owner_id = auth.uid() and not public.est_salarie());

drop policy if exists "requests_proprietaire" on public.requests;
create policy "requests_proprietaire" on public.requests for all to authenticated
  using (owner_id = auth.uid() and not public.est_salarie())
  with check (owner_id = auth.uid() and not public.est_salarie() and exists (
    select 1 from public.employees e where e.id = employee_id and e.owner_id = auth.uid()));

drop policy if exists "pointages_proprietaire" on public.pointages;
create policy "pointages_proprietaire" on public.pointages for all to authenticated
  using (owner_id = auth.uid() and not public.est_salarie())
  with check (owner_id = auth.uid() and not public.est_salarie() and exists (
    select 1 from public.employees e where e.id = employee_id and e.owner_id = auth.uid()));

-- L'ancien lien personnel sans compte est remplacé par les comptes salariés
drop function if exists public.planning_salarie(uuid, date, date);

-- ------------------------------------------------------------ Profil
create or replace function public.mon_profil() returns json
language plpgsql stable security definer set search_path = public as $$
declare e employees;
begin
  if auth.uid() is null then return null; end if;
  select * into e from employees where user_id = auth.uid() limit 1;
  if e.id is null then return json_build_object('role', 'gerant'); end if;
  if not e.active then return json_build_object('role', 'inactif'); end if;
  return json_build_object('role', 'salarie', 'employe', json_build_object(
    'id', e.id, 'prenom', e.first_name, 'nom', e.last_name, 'poste', e.role, 'contrat', e.contract,
    'heures', e.weekly_hours, 'mineur', e.is_minor, 'couleur', e.color, 'conges_solde', e.conges_solde, 'login', e.login));
end $$;

-- ------------------------------------------------------------ Espace salarié : planning publié de l'équipe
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
                 'prenom', e2.first_name, 'poste', e2.role, 'couleur', e2.color, 'day', s.day,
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

-- ------------------------------------------------------------ Espace salarié : demandes
create or replace function public.mes_demandes() returns json
language sql stable security definer set search_path = public as $$
  select coalesce(json_agg(json_build_object('id', r.id, 'type', r.type, 'date_from', r.date_from, 'date_to', r.date_to,
    'motif', r.motif, 'status', r.status, 'reponse', r.reponse, 'created_at', r.created_at, 'decided_at', r.decided_at)
    order by r.date_from desc), '[]'::json)
  from requests r where r.employee_id = (mon_employe()).id and r.date_to >= current_date - 365;
$$;

create or replace function public.creer_demande(p_type text, p_from date, p_to date, p_motif text) returns json
language plpgsql security definer set search_path = public as $$
declare e employees; r requests;
begin
  e := mon_employe();
  if e.id is null then raise exception 'Compte salarié introuvable.'; end if;
  if p_from < (now() at time zone 'Europe/Paris')::date then raise exception 'La date de début est déjà passée.'; end if;
  if (select count(*) from requests where employee_id = e.id and status = 'attente') >= 10 then
    raise exception 'Tu as déjà 10 demandes en attente.';
  end if;
  insert into requests (owner_id, employee_id, type, date_from, date_to, motif)
  values (e.owner_id, e.id, p_type, p_from, coalesce(p_to, p_from), left(coalesce(p_motif, ''), 300))
  returning * into r;
  return json_build_object('id', r.id);
end $$;

create or replace function public.annuler_demande(p_id uuid) returns void
language sql security definer set search_path = public as $$
  update requests set status = 'annulee', decided_at = now()
  where id = p_id and employee_id = (mon_employe()).id and status = 'attente';
$$;

-- ------------------------------------------------------------ Espace salarié : pointage
create or replace function public.pointer(p_action text) returns json
language plpgsql security definer set search_path = public as $$
declare e employees; ouvert pointages; jour date := (now() at time zone 'Europe/Paris')::date;
begin
  e := mon_employe();
  if e.id is null then raise exception 'Compte salarié introuvable.'; end if;
  select * into ouvert from pointages where employee_id = e.id and end_at is null
    and start_at > now() - interval '16 hours' order by start_at desc limit 1;
  if p_action = 'arrivee' then
    if ouvert.id is not null then raise exception 'Tu as déjà pointé ton arrivée.'; end if;
    insert into pointages (owner_id, employee_id, day, start_at) values (e.owner_id, e.id, jour, now());
  elsif p_action = 'depart' then
    if ouvert.id is null then raise exception 'Aucune arrivée en cours.'; end if;
    update pointages set end_at = now() where id = ouvert.id;
  else
    raise exception 'Action inconnue.';
  end if;
  return json_build_object('ok', true);
end $$;

create or replace function public.mes_pointages(p_from date, p_to date) returns json
language sql stable security definer set search_path = public as $$
  select coalesce(json_agg(json_build_object('id', id, 'day', day, 'start_at', start_at, 'end_at', end_at, 'pause', pause)
    order by start_at), '[]'::json)
  from pointages where employee_id = (mon_employe()).id and day between p_from and p_to and p_to - p_from <= 62;
$$;

-- ------------------------------------------------------------ Gérant : code d'activation (valable 7 jours, 5 essais)
create or replace function public.generer_code(p_employee uuid) returns text
language plpgsql security definer set search_path = public, extensions as $$
declare alphabet text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; code text := ''; b bytea := gen_random_bytes(8); i int;
begin
  if public.est_salarie() or not exists (select 1 from employees where id = p_employee and owner_id = auth.uid()) then
    raise exception 'Accès refusé.';
  end if;
  for i in 0..7 loop code := code || substr(alphabet, (get_byte(b, i) % 32) + 1, 1); end loop;
  update employees set code_hash = crypt(code, gen_salt('bf')), code_expires = now() + interval '7 days', code_tries = 0
  where id = p_employee;
  return code;
end $$;

-- Vérification du code : appelée uniquement par la fonction serveur d'activation
create or replace function public.activation_verifier(p_login text, p_code text) returns json
language plpgsql security definer set search_path = public, extensions as $$
declare e employees;
begin
  select * into e from employees where login = lower(trim(p_login)) and active;
  if e.id is null or e.code_hash is null or e.code_expires < now() then
    return json_build_object('ok', false, 'erreur', 'Identifiant ou code invalide, ou code expiré.');
  end if;
  if e.code_tries >= 5 then
    return json_build_object('ok', false, 'erreur', 'Trop d''essais : demande un nouveau code à ton responsable.');
  end if;
  if crypt(upper(trim(p_code)), e.code_hash) <> e.code_hash then
    update employees set code_tries = code_tries + 1 where id = e.id;
    return json_build_object('ok', false, 'erreur', 'Identifiant ou code invalide, ou code expiré.');
  end if;
  update employees set code_hash = null, code_expires = null, code_tries = 0 where id = e.id;
  return json_build_object('ok', true, 'employee_id', e.id, 'user_id', e.user_id, 'login', e.login);
end $$;

-- Droits sur les fonctions
revoke all on function public.est_salarie(), public.mon_employe(), public.mon_profil(), public.planning_equipe(date, date),
  public.mes_demandes(), public.creer_demande(text, date, date, text), public.annuler_demande(uuid), public.pointer(text),
  public.mes_pointages(date, date), public.generer_code(uuid), public.activation_verifier(text, text) from public, anon;
grant execute on function public.est_salarie(), public.mon_employe(), public.mon_profil(), public.planning_equipe(date, date),
  public.mes_demandes(), public.creer_demande(text, date, date, text), public.annuler_demande(uuid), public.pointer(text),
  public.mes_pointages(date, date), public.generer_code(uuid) to authenticated;
grant execute on function public.activation_verifier(text, text) to service_role;
