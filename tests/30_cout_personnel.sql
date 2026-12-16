-- =====================================================================
-- Tests Schedule v23 : coût du personnel par jour (prime cost de Brigade). Base LOCALE de test uniquement.
-- Établissements C et D, inscrits pour ces tests ; un manager et un salarié de C.
-- =====================================================================
\set ON_ERROR_STOP 1
set client_min_messages = notice;
create or replace function pg_temp.verifier(p_cond boolean, p_motif text) returns void language plpgsql as $$
begin
  if p_cond is not true then raise exception 'ÉCHEC : %', p_motif; end if;
  raise notice 'OK  %', p_motif;
end $$;

insert into auth.users (id, email) values
  ('cccccccc-0000-0000-0000-000000000003', 'gerant.c@exemple.fr'),
  ('dddddddd-0000-0000-0000-000000000004', 'gerant.d@exemple.fr'),
  ('cccccccc-0000-0000-0000-0000000000c1', 'manager.c@exemple.fr'),
  ('cccccccc-0000-0000-0000-0000000000c2', 'salarie.c@exemple.fr')
on conflict do nothing;

-- Semaine de test : du lundi 7 au dimanche 13 décembre 2026
set role authenticated;
select set_config('test.uid', 'cccccccc-0000-0000-0000-000000000003', false);
select public.etablissement_creer('Chez C', '2026-12-15', '2026-12-15', false);
insert into reglages (owner_id, taux_charges) values (auth.uid(), 30) on conflict (owner_id) do update set taux_charges = 30;
-- Camille : CDI 39 h, 2 000 € brut, travaille 39 h (pas d'heure sup en plus du contrat)
insert into employees (first_name, last_name, contract, weekly_hours) values ('Camille', 'C', 'CDI', 39);
-- Eliot : extra à 12 €/h, 10 h pointées le samedi
insert into employees (first_name, last_name, contract, weekly_hours) values ('Eliot', 'C', 'extra', 0);
-- Manon (manager) et Sacha (salarié) ont un compte
insert into employees (first_name, last_name, contract, weekly_hours, user_id, access_level)
  values ('Manon', 'C', 'CDI', 0, 'cccccccc-0000-0000-0000-0000000000c1', 'manager'),
         ('Sacha', 'C', 'CDI', 0, 'cccccccc-0000-0000-0000-0000000000c2', 'employe');
insert into salaires (employee_id, salaire_brut, taux_horaire) select id, 2000, 0 from employees where first_name = 'Camille';
insert into salaires (employee_id, salaire_brut, taux_horaire) select id, 0, 12 from employees where first_name = 'Eliot';
-- Camille : 5 jours de 7 h 48 prévus (39 h), du lundi au vendredi, sans pointage
insert into shifts (employee_id, day, start_time, end_time, break_minutes)
  select e.id, d::date, '10:00', '17:48', 0 from employees e, generate_series('2026-12-07'::date, '2026-12-11'::date, interval '1 day') d
  where e.first_name = 'Camille';
-- Eliot : prévu 5 h le samedi mais pointé 10 h (le pointage l'emporte)
insert into shifts (employee_id, day, start_time, end_time) select id, '2026-12-12', '18:00', '23:00' from employees where first_name = 'Eliot';
reset role;
insert into pointages (owner_id, employee_id, day, start_at, end_at, pause)
  select owner_id, id, '2026-12-12', '2026-12-12 14:00+01', '2026-12-13 00:00+01', 0 from employees where first_name = 'Eliot';

-- D : un salarié très bien payé, pour vérifier que rien ne se mélange
set role authenticated;
select set_config('test.uid', 'dddddddd-0000-0000-0000-000000000004', false);
select public.etablissement_creer('Chez D', '2026-12-15', '2026-12-15', false);
insert into employees (first_name, last_name, contract, weekly_hours) values ('Dora', 'D', 'CDI', 35);
insert into salaires (employee_id, salaire_brut, taux_horaire) select id, 9000, 0 from employees where first_name = 'Dora';
insert into shifts (employee_id, day, start_time, end_time) select id, '2026-12-08', '09:00', '16:00' from employees where first_name = 'Dora';

-- ------------------------------------------------------------------ Calcul
select set_config('test.uid', 'cccccccc-0000-0000-0000-000000000003', false);
do $$ declare r json; tot numeric; sam numeric; lun numeric; attendu numeric; begin
  r := public.cout_personnel_jours('2026-12-07', '2026-12-13');
  tot := (r->>'total')::numeric;
  -- Camille : 2000 × 12/52 = 461,54 € ; Eliot : 10 h × 12 € × 1,10 = 132 € ; charges 30 %
  attendu := round((2000 * 12 / 52.0 + 132) * 1.3, 2);
  perform pg_temp.verifier(abs(tot - attendu) < 0.05, format('Coût : semaine de C = %s € (attendu %s €)', tot, attendu));
  select (j->>'cout')::numeric into sam from json_array_elements(r->'jours') j where j->>'d' = '2026-12-12';
  perform pg_temp.verifier(abs(sam - 132 * 1.3) < 0.05, format('Coût : le samedi compte les 10 h pointées de l''extra (%s €)', sam));
  select (j->>'cout')::numeric into lun from json_array_elements(r->'jours') j where j->>'d' = '2026-12-07';
  perform pg_temp.verifier(abs(lun - 2000 * 12 / 52.0 / 5 * 1.3) < 0.05, format('Coût : le salaire de Camille est réparti sur ses 5 jours (%s € le lundi)', lun));
  perform pg_temp.verifier(json_array_length(r->'jours') = 7, 'Coût : un résultat par jour de la période');
end $$;
-- Heures sup : 43 h la même semaine → +4 h à 25 % au-delà de 39 h payées (+20 % de 40 à 43 h)
do $$ declare r json; tot numeric; t numeric; attendu numeric; begin
  reset role;
  insert into shifts (owner_id, employee_id, day, start_time, end_time)
    select owner_id, id, '2026-12-13', '10:00', '14:00' from employees where first_name = 'Camille';
  set role authenticated;
  r := public.cout_personnel_jours('2026-12-07', '2026-12-13');
  t := 2000 / (public.cout_pondere(39) * 52 / 12.0);
  attendu := round((2000 * 12 / 52.0 + t * (public.cout_pondere(43) - public.cout_pondere(39)) + 132) * 1.3, 2);
  tot := (r->>'total')::numeric;
  perform pg_temp.verifier(abs(tot - attendu) < 0.05, format('Coût : heures sup majorées comme la convention HCR (%s €, attendu %s €)', tot, attendu));
end $$;

-- ------------------------------------------------------------------ Étanchéité et droits
do $$ declare r json; begin
  r := public.cout_personnel_jours('2026-12-07', '2026-12-13');
  perform pg_temp.verifier((r->>'total')::numeric < 3000, 'Étanchéité : le coût de C ne contient pas le salaire de D');
end $$;
select set_config('test.uid', 'dddddddd-0000-0000-0000-000000000004', false);
do $$ declare r json; begin
  r := public.cout_personnel_jours('2026-12-07', '2026-12-13');
  perform pg_temp.verifier((r->>'total')::numeric > 2000 and (r->>'total')::numeric < 3000,
    'Étanchéité : D ne voit que son propre personnel');
end $$;
select set_config('test.uid', 'cccccccc-0000-0000-0000-0000000000c1', false);
do $$ declare ok boolean; begin
  begin perform public.cout_personnel_jours('2026-12-07', '2026-12-13'); ok := false; exception when others then ok := true; end;
  perform pg_temp.verifier(ok, 'Droits : un manager ne voit pas le coût du personnel (salaires)');
end $$;
select set_config('test.uid', 'cccccccc-0000-0000-0000-0000000000c2', false);
do $$ declare ok boolean; begin
  begin perform public.cout_personnel_jours('2026-12-07', '2026-12-13'); ok := false; exception when others then ok := true; end;
  perform pg_temp.verifier(ok, 'Droits : un salarié ne voit pas le coût du personnel');
end $$;
select set_config('test.uid', 'cccccccc-0000-0000-0000-000000000003', false);
do $$ declare ok boolean; begin
  begin perform public.cout_personnel_jours('2026-01-01', '2027-12-31'); ok := false; exception when others then ok := true; end;
  perform pg_temp.verifier(ok, 'Garde-fou : période de plus de 400 jours refusée');
end $$;
reset role;
