-- Schedule v11 : planning de l'équipe en tableau côté salarié (identifiant de ligne + liste de l'équipe). Ré-exécutable sans risque.
create or replace function public.planning_equipe(p_from date, p_to date) returns json
language plpgsql stable security definer set search_path = public as $$
declare e employees;
begin
  e := mon_employe();
  if e.id is null or p_to < p_from or p_to - p_from > 62 then return null; end if;
  return json_build_object(
    'semaines', (select coalesce(json_agg(json_build_object('week_start', week_start, 'published_at', published_at)), '[]'::json)
                 from published_weeks where owner_id = e.owner_id and week_start between p_from - 6 and p_to),
    -- Équipe : prénom + initiale du nom seulement (minimisation des données)
    'equipe', (select coalesce(json_agg(json_build_object(
                 'eid', e2.id, 'prenom', e2.first_name, 'initiale', left(e2.last_name, 1),
                 'poste', e2.role, 'couleur', e2.color, 'moi', e2.id = e.id) order by e2.first_name), '[]'::json)
               from employees e2 where e2.owner_id = e.owner_id and e2.active),
    'shifts', (select coalesce(json_agg(json_build_object(
                 'eid', e2.id, 'prenom', e2.first_name, 'poste', e2.role, 'couleur', e2.color, 'day', s.day,
                 'start', s.start_time, 'end', s.end_time, 'pause', s.break_minutes,
                 'note', case when s.employee_id = e.id then s.note else '' end,
                 'moi', s.employee_id = e.id) order by s.day, s.start_time), '[]'::json)
               from shifts s
               join employees e2 on e2.id = s.employee_id
               join published_weeks pw on pw.owner_id = e.owner_id and s.day between pw.week_start and pw.week_start + 6
               where s.owner_id = e.owner_id and s.day between p_from and p_to),
    'absences', (select coalesce(json_agg(json_build_object(
                 'eid', e2.id, 'prenom', e2.first_name, 'moi', r.employee_id = e.id,
                 'type', case when r.employee_id = e.id then r.type else 'absent' end,
                 'date_from', r.date_from, 'date_to', r.date_to)), '[]'::json)
               from requests r join employees e2 on e2.id = r.employee_id
               where r.owner_id = e.owner_id and r.status = 'acceptee' and r.date_to >= p_from and r.date_from <= p_to));
end $$;
