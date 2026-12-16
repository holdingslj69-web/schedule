-- =====================================================================
-- Schedule v24 : indicateurs de l'équipe pour le tableau de bord commun — à exécuter après v23.sql, ré-exécutable
--  - une seule fonction, en lecture seule : tableau_equipe() ;
--  - aujourd'hui (heure de Paris) : salariés prévus au planning, présents (pointage en cours), déjà partis,
--    prévus mais pas encore arrivés alors que leur service a commencé ;
--  - demandes d'absence à valider ; planning de la semaine prochaine publié ou non.
-- Des nombres seulement (aucun nom, aucun salaire). Gérant, administrateurs et managers, limité à son établissement.
-- =====================================================================

create or replace function public.tableau_equipe() returns json
language plpgsql stable security definer set search_path = public as $$
declare
  o uuid := public.mon_etablissement();
  maintenant timestamp := (now() at time zone 'Europe/Paris');
  j date := maintenant::date;
  lundi_suivant date := j - (extract(isodow from j)::int - 1) + 7;
begin
  if o is null or not public.peut_gerer() then raise exception 'Réservé au gérant et aux responsables.'; end if;
  return (
    with prevus as (
      select distinct s.employee_id, min(s.start_time) over (partition by s.employee_id) as debut
      from shifts s join employees e on e.id = s.employee_id and e.active
      where s.owner_id = o and s.day = j
    ),
    pointe as (
      select p.employee_id, bool_or(p.end_at is null) as present
      from pointages p where p.owner_id = o and p.day = j group by 1
    )
    select json_build_object(
      'jour', j,
      'prevus', (select count(distinct employee_id) from prevus),
      'presents', (select count(*) from pointe where present),
      'partis', (select count(*) from pointe where not present),
      'pas_arrives', (select count(distinct pv.employee_id) from prevus pv
                       left join pointe pt on pt.employee_id = pv.employee_id
                       where pt.employee_id is null and pv.debut <= maintenant::time),
      'demandes', (select count(*) from requests r where r.owner_id = o and r.status = 'attente'),
      'semaine_suivante', lundi_suivant,
      'semaine_suivante_publiee', exists (select 1 from published_weeks w where w.owner_id = o and w.week_start = lundi_suivant))
  );
end $$;

revoke all on function public.tableau_equipe() from public, anon;
grant execute on function public.tableau_equipe() to authenticated;

select 'Schedule v24 installée : indicateurs de l''équipe pour le tableau de bord' as resultat;
