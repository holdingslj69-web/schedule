-- =====================================================================
-- Schedule v23 : coût du personnel par jour (pour le prime cost de Brigade) — à exécuter après v22.sql, ré-exécutable
--  - une seule fonction, en lecture seule : cout_personnel_jours(début, fin) ;
--  - heures pointées quand il y en a, sinon heures prévues au planning ;
--  - même calcul que l'appli (js/cout.js) : salaire mensualisé (52/12), majorations HCR des heures sup
--    (+10 % / +20 % / +50 %), heures complémentaires des temps partiels, extras à l'heure + 10 % de congés payés,
--    puis charges patronales estimées (Réglages › taux de charges) ;
--  - le coût d'une semaine est réparti sur les jours au prorata des minutes travaillées.
-- Réservé au gérant et aux administrateurs (les salaires ne sortent jamais), et toujours limité à son établissement.
-- Estimation indicative, à faire valider par le cabinet de paie.
-- =====================================================================

create or replace function public.cout_pondere(h numeric) returns numeric
language sql immutable as $$
  select least(h, 35)
    + 1.1 * greatest(0, least(h, 39) - 35)
    + 1.2 * greatest(0, least(h, 43) - 39)
    + 1.5 * greatest(0, h - 43);
$$;

create or replace function public.cout_personnel_jours(p_debut date, p_fin date) returns json
language plpgsql stable security definer set search_path = public as $$
declare
  o uuid := public.mon_etablissement();
  lundi date; dimanche date; charges numeric;
begin
  if o is null or not public.est_admin() then raise exception 'Réservé au gérant et aux administrateurs.'; end if;
  if p_debut is null or p_fin is null or p_fin < p_debut then raise exception 'Période incorrecte.'; end if;
  if p_fin - p_debut > 400 then raise exception 'Période trop longue (400 jours au plus).'; end if;
  lundi := p_debut - (extract(isodow from p_debut)::int - 1);
  dimanche := p_fin + (7 - extract(isodow from p_fin)::int);
  select coalesce(r.taux_charges, 30) into charges from reglages r where r.owner_id = o;
  charges := coalesce(charges, 30);

  return (
    with jours as (
      select d::date as d from generate_series(lundi, dimanche, interval '1 day') d
    ),
    pointe as (   -- minutes pointées (pointages terminés seulement)
      select p.employee_id, p.day as d,
        sum(greatest(0, extract(epoch from (p.end_at - p.start_at)) / 60 - p.pause)) as mn
      from pointages p
      where p.owner_id = o and p.end_at is not null and p.day between lundi and dimanche
      group by 1, 2
    ),
    prevu as (    -- minutes prévues au planning (fin <= début = après minuit)
      select s.employee_id, s.day as d,
        sum(greatest(0, extract(epoch from (s.end_time - s.start_time)) / 60
          + case when s.end_time <= s.start_time then 1440 else 0 end - s.break_minutes)) as mn
      from shifts s
      where s.owner_id = o and s.day between lundi and dimanche
      group by 1, 2
    ),
    minutes as (  -- pointé si le salarié a pointé ce jour-là, sinon prévu
      select coalesce(pt.employee_id, pv.employee_id) as employee_id, coalesce(pt.d, pv.d) as d,
        coalesce(pt.mn, pv.mn, 0) as mn
      from pointe pt full join prevu pv on pv.employee_id = pt.employee_id and pv.d = pt.d
    ),
    sal as (
      select e.id, e.contract, coalesce(e.weekly_hours, 0)::numeric as c, e.active,
        coalesce(nullif(s.salaire_brut, 0), e.salaire_brut, 0)::numeric as brut,
        coalesce(nullif(s.taux_horaire, 0), e.taux_horaire, 0)::numeric as th
      from employees e left join salaires s on s.employee_id = e.id
      where e.owner_id = o
    ),
    taux as (     -- taux horaire de base (même règle que tauxHoraire de js/cout.js)
      select id, contract, c, active, brut,
        case
          when contract = 'extra' then th
          when th > 0 and c > 0 then th
          when brut = 0 or c = 0 then 0
          when c >= 35 then brut / (public.cout_pondere(c) * 52 / 12)
          else brut / (c * 52 / 12)
        end as t
      from sal
    ),
    semaines as (
      select j.d - (extract(isodow from j.d)::int - 1) as sem, j.d from jours j
    ),
    par_jour as (
      select t.id, sm.sem, sm.d, coalesce(m.mn, 0) as mn, t.contract, t.c, t.t, t.brut, t.active
      from taux t cross join semaines sm
      left join minutes m on m.employee_id = t.id and m.d = sm.d
    ),
    par_semaine as (
      select id, sem, sum(mn) as mn_sem, max(contract) as contract, max(c) as c, max(t) as t, max(brut) as brut, bool_or(active) as active
      from par_jour group by id, sem
    ),
    brut_semaine as (
      select id, sem, mn_sem,
        (case when contract = 'extra' or not active then 0 else brut * 12 / 52 end)
        + case
            when t = 0 then 0
            when contract = 'extra' then mn_sem / 60 * t * 1.1
            when mn_sem / 60 <= c then 0
            when c >= 35 then t * (public.cout_pondere(mn_sem / 60) - public.cout_pondere(c))
            else t * (1.1 * least(mn_sem / 60 - c, c / 10) + 1.25 * greatest(0, mn_sem / 60 - c - c / 10))
          end as brut_sem
      from par_semaine
    ),
    reparti as (  -- au prorata des minutes ; semaine sans heure : salaire fixe réparti sur les 7 jours
      select pj.d, pj.mn,
        case when bs.mn_sem > 0 then bs.brut_sem * pj.mn / bs.mn_sem else bs.brut_sem / 7 end as brut_j
      from par_jour pj join brut_semaine bs on bs.id = pj.id and bs.sem = pj.sem
    ),
    total as (
      select d, round(sum(mn))::int as minutes, round(sum(brut_j) * (1 + charges / 100), 2) as cout
      from reparti where d between p_debut and p_fin group by d
    )
    select json_build_object(
      'jours', coalesce((select json_agg(json_build_object('d', d, 'minutes', minutes, 'cout', cout) order by d) from total), '[]'::json),
      'total', coalesce((select sum(cout) from total), 0),
      'taux_charges', charges,
      'estimation', true)
  );
end $$;

revoke all on function public.cout_pondere(numeric), public.cout_personnel_jours(date, date) from public, anon;
grant execute on function public.cout_pondere(numeric), public.cout_personnel_jours(date, date) to authenticated;

select 'Schedule v23 installée : coût du personnel par jour (prime cost de Brigade)' as resultat;
