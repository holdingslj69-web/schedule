-- Schedule v17 : deux lignes en haut du planning
--   1. les horaires du restaurant (horaires habituels par jour de la semaine, modifiables pour un jour précis)
--   2. les commentaires du jour (événement, fête, groupe…)
-- Ré-exécutable sans risque. À coller dans Supabase > SQL Editor > Run, après v16.
--
-- Qui voit / modifie quoi :
--   Gérant, administrateur, manager : voient et modifient (comme le planning).
--   Salarié : voit les horaires et les commentaires des semaines publiées, uniquement par la fonction planning_infos_jours.
-- Données : aucune donnée personnelle de salarié. Éviter d'écrire le nom de clients dans les commentaires (RGPD) :
-- « Groupe de 25 à 20h » plutôt que « Anniversaire de M. Dupont ».

-- ------------------------------------------------------------ 1. Horaires habituels (un par jour de la semaine, 1 = lundi … 7 = dimanche)
create table if not exists public.horaires_restaurant (
  owner_id uuid not null default public.mon_etablissement() references auth.users(id) on delete cascade,
  jour_semaine int not null check (jour_semaine between 1 and 7),
  horaires text not null default '' check (char_length(horaires) <= 80),
  updated_at timestamptz not null default now(),
  primary key (owner_id, jour_semaine)
);

-- ------------------------------------------------------------ 2. Un jour précis : horaires différents (vide = horaires habituels) et commentaire
create table if not exists public.planning_jours (
  owner_id uuid not null default public.mon_etablissement() references auth.users(id) on delete cascade,
  day date not null,
  horaires text not null default '' check (char_length(horaires) <= 80),
  commentaire text not null default '' check (char_length(commentaire) <= 300),
  updated_at timestamptz not null default now(),
  primary key (owner_id, day)
);

grant select, insert, update, delete on public.horaires_restaurant, public.planning_jours to authenticated;
revoke all on public.horaires_restaurant, public.planning_jours from anon;
alter table public.horaires_restaurant enable row level security;
alter table public.planning_jours enable row level security;

drop policy if exists "horaires_restaurant_gestion" on public.horaires_restaurant;
create policy "horaires_restaurant_gestion" on public.horaires_restaurant for all to authenticated
  using (owner_id = public.mon_etablissement() and public.peut_gerer())
  with check (owner_id = public.mon_etablissement() and public.peut_gerer());

drop policy if exists "planning_jours_gestion" on public.planning_jours;
create policy "planning_jours_gestion" on public.planning_jours for all to authenticated
  using (owner_id = public.mon_etablissement() and public.peut_gerer())
  with check (owner_id = public.mon_etablissement() and public.peut_gerer());

-- ------------------------------------------------------------ 3. Lecture par les salariés : semaines publiées seulement
create or replace function public.planning_infos_jours(p_from date, p_to date) returns json
language plpgsql stable security definer set search_path = public as $$
declare e employees;
begin
  e := mon_employe();
  if e.id is null or p_to < p_from or p_to - p_from > 62 then return '[]'::json; end if;
  return (select coalesce(json_agg(json_build_object('day', d.day,
      'horaires', coalesce(nullif(j.horaires, ''), h.horaires, ''), 'commentaire', coalesce(j.commentaire, '')) order by d.day), '[]'::json)
    from (select generate_series(p_from, p_to, interval '1 day')::date as day) d
    join published_weeks pw on pw.owner_id = e.owner_id and d.day between pw.week_start and pw.week_start + 6
    left join planning_jours j on j.owner_id = e.owner_id and j.day = d.day
    left join horaires_restaurant h on h.owner_id = e.owner_id and h.jour_semaine = extract(isodow from d.day)::int);
end $$;

revoke all on function public.planning_infos_jours(date, date) from public, anon;
grant execute on function public.planning_infos_jours(date, date) to authenticated;

select 'Schedule v17 installé : horaires du restaurant et commentaires du jour sur le planning' as resultat;
