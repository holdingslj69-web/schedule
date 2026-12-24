-- Tests Schedule v28 : coût du personnel, cas vérifiés à la main. Base LOCALE de test uniquement.
\set ON_ERROR_STOP 1
set client_min_messages = notice;
create or replace function pg_temp.verifier(p_cond boolean, p_motif text) returns void language plpgsql as $$
begin if p_cond is not true then raise exception 'ÉCHEC : %', p_motif; end if; raise notice 'OK  %', p_motif; end $$;
insert into auth.users (id, email) values ('acacacac-0000-0000-0000-000000000001', 'gerant.v28@exemple.fr') on conflict do nothing;
set role authenticated;
select set_config('test.uid', 'acacacac-0000-0000-0000-000000000001', false);
select public.etablissement_creer('Chez V', '2026-12-15', '2026-12-15', false);
insert into reglages (owner_id, taux_charges) values (auth.uid(), 0) on conflict (owner_id) do update set taux_charges = 0;   -- charges à 0 : chiffres faciles à refaire
-- 2 600 € brut par mois = 600 € par semaine (× 12 / 52), 39 h
create or replace function pg_temp.seul(p_prenom text) returns void language sql as $$
  update employees set active = first_name = p_prenom or first_name like p_prenom || '%' where owner_id = auth.uid() $$;
insert into employees (first_name, last_name, contract, weekly_hours, date_entree) values ('Ana', 'V', 'CDI', 39, '2026-01-01');
insert into salaires (employee_id, salaire_brut, taux_horaire) select id, 2600, 0 from employees where first_name = 'Ana' and owner_id = auth.uid();
create or replace function pg_temp.sem(p_lundi date) returns numeric language sql as $$ select (public.cout_personnel_jours(p_lundi, p_lundi + 6)->>'total')::numeric $$;
select pg_temp.verifier(abs(pg_temp.sem('2026-03-02') - 600) < .05, 'Semaine ordinaire : 2 600 € × 12 ÷ 52 = 600 €');
select pg_temp.verifier(pg_temp.sem('2025-12-22') = 0, 'Avant son embauche : 0 €');
select pg_temp.verifier(abs(pg_temp.sem('2025-12-29') - round(600 * 4 / 7.0, 2)) < .05, 'Embauche un jeudi : 4 jours sur 7');
insert into requests (employee_id, type, date_from, date_to, status) select id, 'sans_solde', '2026-03-09', '2026-03-10', 'acceptee' from employees where first_name = 'Ana' and owner_id = auth.uid();
select pg_temp.verifier(abs(pg_temp.sem('2026-03-09') - 360) < .05, 'Deux jours sans solde : 3 jours payés sur 5, soit 360 €');
-- Créneau oublié un jour d'arrêt maladie : pas d'heures, le salaire reste compté
insert into requests (employee_id, type, date_from, date_to, status) select id, 'maladie', '2026-03-16', '2026-03-22', 'acceptee' from employees where first_name = 'Ana' and owner_id = auth.uid();
insert into shifts (employee_id, day, start_time, end_time) select id, '2026-03-17', '10:00', '18:00' from employees where first_name = 'Ana' and owner_id = auth.uid();
select pg_temp.verifier((select sum((j->>'minutes')::int) = 0 from json_array_elements(public.cout_personnel_jours('2026-03-16', '2026-03-22')->'jours') j), 'Créneau oublié un jour d''absence : zéro heure');
-- 1 jour de congé payé + 4 jours de 9 h = 36 h + 7,8 h = 43,8 h : 4,8 h en plus du contrat (4 h à 20 %, 0,8 h à 50 %)
insert into requests (employee_id, type, date_from, date_to, status) select id, 'conges', '2026-03-23', '2026-03-23', 'acceptee' from employees where first_name = 'Ana' and owner_id = auth.uid();
insert into shifts (employee_id, day, start_time, end_time) select id, d::date, '09:00', '18:00' from employees, generate_series('2026-03-24'::date, '2026-03-27', interval '1 day') d where first_name = 'Ana' and owner_id = auth.uid();
select pg_temp.verifier(abs(pg_temp.sem('2026-03-23') - (600 + 600 / 39.4 * (4 * 1.2 + .8 * 1.5))) < .05, format('Congé payé compté pour les heures sup : %s €', pg_temp.sem('2026-03-23')));
-- Partie le 31 mars : les semaines passées ne changent pas, plus rien ensuite
reset role;
insert into registre (owner_id, employee_id, nom, prenoms, date_entree, date_sortie) select owner_id, id, 'V', 'Ana', '2026-01-01', '2026-03-31' from employees where first_name = 'Ana' and owner_id = 'acacacac-0000-0000-0000-000000000001';
update employees set active = false where first_name = 'Ana' and owner_id = 'acacacac-0000-0000-0000-000000000001';
set role authenticated;
select pg_temp.verifier(abs(pg_temp.sem('2026-03-02') - 600) < .05, 'Salarié parti : ses anciennes semaines gardent leur coût');
select pg_temp.verifier(pg_temp.sem('2026-04-06') = 0, 'Salarié parti : 0 € après sa sortie');
reset role;
