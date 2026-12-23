-- =====================================================================
-- Schedule v28 : contrôle des calculs — à exécuter après v27.sql, ré-exécutable
--  Coût du personnel par jour (remplace celui de la v23), mêmes règles que js/cout.js :
--  - un salarié ne compte qu'entre son entrée et sa sortie (registre du personnel, sinon date d'entrée de la fiche) ;
--    avant, un salarié devenu inactif disparaissait aussi des semaines passées, et une embauche à venir comptait déjà ;
--  - jours non payés (sans solde, injustifiés, congé parental) retirés du salaire, 5 par semaine au plus ;
--  - créneau resté au planning un jour d'absence accordée et sans pointage : zéro heure ;
--  - congés payés comptés pour déclencher les heures sup (Cass. soc., 10 septembre 2025, n° 23-14.455) ;
--  - salaires lus au même endroit que l'appli (table salaires) ;
--  - semaine sans heure : salaire réparti sur les jours où l'équipe travaille.
--  Compteur de congés : pas de jours acquis pour un mois entier sans solde, injustifié ou en congé parental.
-- Estimations indicatives, à faire valider par le cabinet de paie.
-- =====================================================================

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
  charges := coalesce((select r.taux_charges from reglages r where r.owner_id = o), 30);

  return (
    with jours as (select d::date as d, d::date - (extract(isodow from d)::int - 1) as sem from generate_series(lundi, dimanche, interval '1 day') d),
    pointe as (   -- minutes pointées (pointages terminés seulement)
      select p.employee_id, p.day as d, sum(greatest(0, extract(epoch from (p.end_at - p.start_at)) / 60 - p.pause)) as mn
      from pointages p where p.owner_id = o and p.end_at is not null and p.day between lundi and dimanche group by 1, 2
    ),
    prevu as (    -- minutes prévues au planning (fin <= début = après minuit)
      select s.employee_id, s.day as d,
        sum(greatest(0, extract(epoch from (s.end_time - s.start_time)) / 60 + case when s.end_time <= s.start_time then 1440 else 0 end - s.break_minutes)) as mn
      from shifts s where s.owner_id = o and s.day between lundi and dimanche group by 1, 2
    ),
    abs as (      -- absences accordées, jour par jour
      select r.employee_id, j.d, bool_or(r.type <> 'soiree') as absent, bool_or(r.type = 'conges') as cp,
        bool_or(r.type in ('sans_solde', 'injustifiee', 'parental') or r.justifiee is false) as non_paye
      from requests r join jours j on j.d between r.date_from and r.date_to
      where r.owner_id = o and r.status = 'acceptee' group by 1, 2
    ),
    reg as (
      select g.employee_id, min(g.date_entree) as entree, case when bool_or(g.date_sortie is null) then null else max(g.date_sortie) end as sortie
      from registre g where g.owner_id = o and g.employee_id is not null and g.categorie = 'salarie' group by 1
    ),
    sal as (
      select e.id, e.contract, coalesce(e.weekly_hours, 0)::numeric as c, e.active, e.role,
        case when reg.employee_id is not null then reg.entree else e.date_entree end as entree, reg.sortie,
        coalesce(s.salaire_brut, 0)::numeric as brut, coalesce(s.taux_horaire, 0)::numeric as th   -- table salaires seulement, comme l'appli
      from employees e left join salaires s on s.employee_id = e.id left join reg on reg.employee_id = e.id where e.owner_id = o
    ),
    taux as (     -- taux horaire de base (même règle que tauxHoraire de js/cout.js)
      select sal.*, case when contract = 'extra' then th when th > 0 and c > 0 then th when brut = 0 or c = 0 then 0
        when c >= 35 then brut / (public.cout_pondere(c) * 52 / 12) else brut / (c * 52 / 12) end as t from sal
    ),
    par_jour as (
      select t.id, j.sem, j.d, coalesce(pt.mn, case when a.absent then 0 else pv.mn end, 0) as mn, coalesce(a.cp, false) as cp, coalesce(a.non_paye, false) as non_paye,
        (t.entree is null or j.d >= t.entree) and (t.sortie is null or j.d <= t.sortie) as la
      from taux t cross join jours j
        left join pointe pt on pt.employee_id = t.id and pt.d = j.d left join prevu pv on pv.employee_id = t.id and pv.d = j.d left join abs a on a.employee_id = t.id and a.d = j.d
    ),
    par_semaine as (
      select id, sem, sum(mn) as mn, count(*) filter (where la) as la, least(5, count(*) filter (where non_paye)) as non_payes,
        least(count(*) filter (where cp and mn = 0), greatest(0, 5 - count(*) filter (where mn > 0))) as cp
      from par_jour group by 1, 2
    ),
    brut_semaine as (
      select s.id, s.sem, s.mn, t.t, t.c, t.contract, (s.mn + case when t.contract = 'extra' then 0 else round(s.cp * t.c / 5 * 60) end) / 60 as h,
        case when t.contract = 'extra' then 0 else t.brut * 12 / 52 * (1 - s.non_payes / 5.0)
          * case when not t.active and t.sortie is null then case when s.mn > 0 then 7 else 0 end when s.la > 0 then s.la when s.mn > 0 then 7 else 0 end / 7.0 end as fixe
      from par_semaine s join taux t on t.id = s.id
    ),
    cout_semaine as (
      select id, sem, mn, fixe + case when t = 0 then 0 when contract = 'extra' then mn / 60 * t * 1.1 when h <= c then 0
        when c >= 35 then t * (public.cout_pondere(h) - public.cout_pondere(c)) else t * (1.1 * least(h - c, c / 10) + 1.25 * greatest(0, h - c - c / 10)) end as brut
      from brut_semaine
    ),
    ouverts as (select d, sem from par_jour group by 1, 2 having sum(mn) > 0),
    nb as (select sem, count(*) as n from ouverts group by 1),
    reparti as (  -- selon les heures du jour ; semaine sans heure : sur les jours où l'équipe travaille (sinon les 7 jours)
      select pj.d, pj.mn, case when cs.mn > 0 then cs.brut * pj.mn / cs.mn when nb.n is null then cs.brut / 7 when ou.d is not null then cs.brut / nb.n else 0 end as brut
      from par_jour pj join cout_semaine cs on cs.id = pj.id and cs.sem = pj.sem left join nb on nb.sem = pj.sem left join ouverts ou on ou.d = pj.d
    ),
    total as (select d, round(sum(mn))::int as minutes, round(sum(brut) * (1 + charges / 100), 2) as cout from reparti where d between p_debut and p_fin group by d)
    select json_build_object(
      'jours', coalesce((select json_agg(json_build_object('d', d, 'minutes', minutes, 'cout', cout) order by d) from total), '[]'::json),
      'total', coalesce((select sum(cout) from total), 0),
      'taux_charges', charges,
      'direction', exists (select 1 from taux where role = 'direction' and active and t > 0),
      'sans_salaire', (select count(*) from taux where active and t = 0 and role <> 'direction'),
      'estimation', true)
  );
end $$;
revoke all on function public.cout_personnel_jours(date, date) from public, anon;
grant execute on function public.cout_personnel_jours(date, date) to authenticated;

create or replace function public.cp_compteur(p_employee uuid) returns json
language sql stable security definer set search_path = public as $$
  with e as (select * from employees where id = p_employee),
  mois as (
    select (g - interval '1 month')::date as debut, (g - interval '1 day')::date as fin
    from e, generate_series(date_trunc('month', e.cp_reference) + interval '1 month', date_trunc('month', current_date), interval '1 month') g
  ),
  acquis as (
    select coalesce(sum(case
      when exists (select 1 from requests r where r.employee_id = p_employee and r.status = 'acceptee' and (r.type in ('sans_solde', 'injustifiee', 'parental') or r.justifiee is false)
        and r.date_from <= mois.debut and r.date_to >= mois.fin) then 0
      when exists (select 1 from requests r where r.employee_id = p_employee and r.type = 'maladie' and r.status = 'acceptee'
        and r.date_from <= mois.debut and r.date_to >= mois.fin) then 2.0 else 2.5 end), 0) as j
    from mois
  ),
  pris as (
    select coalesce(sum(r.jours_decomptes), 0) as j from requests r, e
    where r.employee_id = p_employee and r.type = 'conges' and r.status = 'acceptee' and r.date_from >= e.cp_reference
  )
  select json_build_object('initial', e.conges_solde, 'reference', e.cp_reference, 'acquis', acquis.j, 'pris', pris.j, 'solde', e.conges_solde + acquis.j - pris.j)
  from e, acquis, pris;
$$;

select 'Schedule v28 installée : contrôle des calculs' as resultat;
