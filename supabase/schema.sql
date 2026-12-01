-- Schedule : schéma de la base (à coller dans Supabase > SQL Editor > Run)

create extension if not exists pgcrypto;

create table if not exists public.employees (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  first_name text not null check (char_length(first_name) between 1 and 40),
  last_name text not null default '' check (char_length(last_name) <= 60),
  role text not null default 'salle' check (role in ('cuisine', 'salle', 'direction', 'autre')),
  contract text not null default 'CDI' check (contract in ('CDI', 'CDD', 'extra', 'apprenti')),
  weekly_hours numeric(4,1) not null default 39 check (weekly_hours between 0 and 48),
  is_minor boolean not null default false,
  phone text not null default '' check (char_length(phone) <= 20),
  color text not null default '#2f6f4f' check (color ~ '^#[0-9a-fA-F]{6}$'),
  active boolean not null default true,
  share_token uuid not null default gen_random_uuid() unique,
  created_at timestamptz not null default now()
);

create table if not exists public.shifts (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  employee_id uuid not null references public.employees(id) on delete cascade,
  day date not null,
  start_time time not null,
  end_time time not null,               -- une fin <= début signifie « après minuit »
  break_minutes int not null default 0 check (break_minutes between 0 and 240),
  note text not null default '' check (char_length(note) <= 80),
  created_at timestamptz not null default now()
);
create index if not exists shifts_owner_day on public.shifts (owner_id, day);
create index if not exists shifts_employee_day on public.shifts (employee_id, day);

create table if not exists public.published_weeks (
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  week_start date not null check (extract(isodow from week_start) = 1),
  published_at timestamptz not null default now(),
  primary key (owner_id, week_start)
);

-- Accès API (le projet n'expose pas automatiquement les nouvelles tables)
grant usage on schema public to anon, authenticated;
grant select, insert, update, delete on public.employees, public.shifts, public.published_weeks to authenticated;
revoke all on public.employees, public.shifts, public.published_weeks from anon;

-- Sécurité : chaque compte ne voit et ne modifie que ses propres données
alter table public.employees enable row level security;
alter table public.shifts enable row level security;
alter table public.published_weeks enable row level security;

drop policy if exists "employees_proprietaire" on public.employees;
create policy "employees_proprietaire" on public.employees for all to authenticated
  using (owner_id = auth.uid()) with check (owner_id = auth.uid());

drop policy if exists "shifts_proprietaire" on public.shifts;
create policy "shifts_proprietaire" on public.shifts for all to authenticated
  using (owner_id = auth.uid())
  with check (owner_id = auth.uid() and exists (
    select 1 from public.employees e where e.id = employee_id and e.owner_id = auth.uid()));

drop policy if exists "published_proprietaire" on public.published_weeks;
create policy "published_proprietaire" on public.published_weeks for all to authenticated
  using (owner_id = auth.uid()) with check (owner_id = auth.uid());

-- Lecture par lien personnel (sans compte) : uniquement les semaines publiées,
-- uniquement prénom, poste et horaires, sur 5 semaines maximum.
create or replace function public.planning_salarie(p_token uuid, p_from date, p_to date)
returns json
language sql
stable
security definer
set search_path = public
as $$
  with emp as (
    select * from employees where share_token = p_token and active
  )
  select json_build_object(
    'employe', (select json_build_object('prenom', first_name, 'role', role) from emp),
    'shifts', (
      select coalesce(json_agg(json_build_object(
        'prenom', e2.first_name, 'role', e2.role, 'day', s.day,
        'start', s.start_time, 'end', s.end_time, 'pause', s.break_minutes,
        'moi', s.employee_id = emp.id
      ) order by s.day, s.start_time), '[]'::json)
      from emp
      join shifts s on s.owner_id = emp.owner_id
      join employees e2 on e2.id = s.employee_id
      join published_weeks pw on pw.owner_id = emp.owner_id
        and s.day between pw.week_start and pw.week_start + 6
      where s.day between p_from and p_to
    )
  )
  where exists (select 1 from emp) and p_to >= p_from and p_to - p_from <= 40;
$$;

revoke all on function public.planning_salarie(uuid, date, date) from public;
grant execute on function public.planning_salarie(uuid, date, date) to anon, authenticated;
