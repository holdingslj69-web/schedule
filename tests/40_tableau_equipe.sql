-- =====================================================================
-- Tests Schedule v24 : indicateurs de l'équipe du tableau de bord. Base LOCALE de test uniquement.
-- Établissements E et G, un manager et un salarié de E.
-- =====================================================================
\set ON_ERROR_STOP 1
set client_min_messages = notice;
create or replace function pg_temp.verifier(p_cond boolean, p_motif text) returns void language plpgsql as $$
begin
  if p_cond is not true then raise exception 'ÉCHEC : %', p_motif; end if;
  raise notice 'OK  %', p_motif;
end $$;

insert into auth.users (id, email) values
  ('eeeeeeee-0000-0000-0000-000000000005', 'gerant.e@exemple.fr'),
  ('99999999-0000-0000-0000-000000000006', 'gerant.g@exemple.fr'),
  ('eeeeeeee-0000-0000-0000-0000000000e1', 'manager.e@exemple.fr'),
  ('eeeeeeee-0000-0000-0000-0000000000e2', 'salarie.e@exemple.fr')
on conflict do nothing;

set role authenticated;
select set_config('test.uid', 'eeeeeeee-0000-0000-0000-000000000005', false);
select public.etablissement_creer('Chez E', '2026-12-15', '2026-12-15', false);
insert into employees (first_name, last_name, user_id, access_level) values
  ('Emma', 'E', 'eeeeeeee-0000-0000-0000-0000000000e1', 'manager'),
  ('Enzo', 'E', 'eeeeeeee-0000-0000-0000-0000000000e2', 'employe');
insert into employees (first_name, last_name) values ('Elsa', 'E'), ('Ezra', 'E');
-- Aujourd'hui (heure de Paris) : Emma et Enzo prévus dès 00:00 (service commencé), Elsa prévue à 23:59, Ezra non prévu
insert into shifts (employee_id, day, start_time, end_time)
  select id, (now() at time zone 'Europe/Paris')::date, '00:00', '23:59' from employees where first_name in ('Emma', 'Enzo');
insert into shifts (employee_id, day, start_time, end_time)
  select id, (now() at time zone 'Europe/Paris')::date, '23:59', '23:58' from employees where first_name = 'Elsa';
reset role;
-- Emma est là (pointage en cours) ; Enzo n'est pas arrivé
insert into pointages (owner_id, employee_id, day, start_at)
  select owner_id, id, (now() at time zone 'Europe/Paris')::date, now() - interval '1 minute' from employees where first_name = 'Emma';
insert into requests (owner_id, employee_id, type, date_from, date_to)
  select owner_id, id, 'conges', current_date + 20, current_date + 22 from employees where first_name = 'Enzo';

-- G : une équipe plus grande, rien ne doit se mélanger
set role authenticated;
select set_config('test.uid', '99999999-0000-0000-0000-000000000006', false);
select public.etablissement_creer('Chez G', '2026-12-15', '2026-12-15', false);
insert into employees (first_name, last_name) select 'G' || g, 'G' from generate_series(1, 5) g;
insert into shifts (employee_id, day, start_time, end_time)
  select id, (now() at time zone 'Europe/Paris')::date, '00:00', '23:59' from employees where last_name = 'G';
reset role;
insert into requests (owner_id, employee_id, type, date_from, date_to)
  select owner_id, id, 'conges', current_date + 5, current_date + 6 from employees where last_name = 'G';

-- ------------------------------------------------------------------ Chiffres de E
set role authenticated;
select set_config('test.uid', 'eeeeeeee-0000-0000-0000-000000000005', false);
do $$ declare r json; begin
  r := public.tableau_equipe();
  perform pg_temp.verifier((r->>'prevus')::int = 3, format('Équipe : 3 salariés prévus aujourd''hui chez E (%s)', r->>'prevus'));
  perform pg_temp.verifier((r->>'presents')::int = 1, 'Équipe : 1 présent (pointage en cours)');
  perform pg_temp.verifier((r->>'pas_arrives')::int = 1, 'Équipe : 1 prévu dont le service a commencé n''est pas arrivé');
  perform pg_temp.verifier((r->>'demandes')::int = 1, 'Équipe : 1 demande à valider');
  perform pg_temp.verifier(r::text !~ '(Emma|Enzo|Elsa|salaire)', 'Équipe : aucun nom ni salaire dans le résultat');
end $$;
-- Le manager voit les mêmes nombres ; le salarié est refusé
select set_config('test.uid', 'eeeeeeee-0000-0000-0000-0000000000e1', false);
select pg_temp.verifier((public.tableau_equipe()->>'prevus')::int = 3, 'Droits : un manager voit les indicateurs de son équipe');
select set_config('test.uid', 'eeeeeeee-0000-0000-0000-0000000000e2', false);
do $$ declare ok boolean; begin
  begin perform public.tableau_equipe(); ok := false; exception when others then ok := true; end;
  perform pg_temp.verifier(ok, 'Droits : un salarié n''a pas accès au tableau de bord');
end $$;
-- G ne voit que les siens
select set_config('test.uid', '99999999-0000-0000-0000-000000000006', false);
do $$ declare r json; begin
  r := public.tableau_equipe();
  perform pg_temp.verifier((r->>'prevus')::int = 5 and (r->>'demandes')::int = 5 and (r->>'presents')::int = 0,
    'Étanchéité : G ne compte que son équipe et ses demandes');
end $$;
reset role;
