-- =====================================================================
-- Tests Schedule v25 : cagnotte de primes. Base LOCALE de test uniquement.
-- =====================================================================
\set ON_ERROR_STOP 1
set client_min_messages = notice;
create or replace function pg_temp.verifier(p_cond boolean, p_motif text) returns void language plpgsql as $$
begin
  if p_cond is not true then raise exception 'ÉCHEC : %', p_motif; end if;
  raise notice 'OK  %', p_motif;
end $$;
create or replace function pg_temp.refuse(p_sql text, p_motif text) returns void language plpgsql as $$
declare ok boolean := false;
begin
  begin execute p_sql; exception when others then ok := true; end;
  perform pg_temp.verifier(ok, p_motif);
end $$;

insert into auth.users (id, email) values
  ('abababab-0000-0000-0000-000000000001', 'gerant.p@exemple.fr'), ('abababab-0000-0000-0000-000000000002', 'gerant.q@exemple.fr'),
  ('abababab-0000-0000-0000-0000000000a1', 'paul@exemple.fr'), ('abababab-0000-0000-0000-0000000000a2', 'lea@exemple.fr')
on conflict do nothing;
set role authenticated;
select set_config('test.uid', 'abababab-0000-0000-0000-000000000002', false);
select public.etablissement_creer('Chez Q', '2026-12-15', '2026-12-15', false);
select set_config('test.uid', 'abababab-0000-0000-0000-000000000001', false);
select public.etablissement_creer('Chez P', '2026-12-15', '2026-12-15', false);
insert into employees (first_name, last_name, user_id, access_level, role, weekly_hours) values
  ('Paul', 'P', 'abababab-0000-0000-0000-0000000000a1', 'employe', 'salle', 39),
  ('Lea', 'P', 'abababab-0000-0000-0000-0000000000a2', 'manager', 'cuisine', 19.5);
insert into employees (first_name, last_name, role) values ('Boss', 'P', 'direction');

-- Trimestre déjà terminé : 3 mois à 30 000 €, tous les jours pareils
insert into primes_trimestres (debut, objectifs, poids, cout_prevu, publie)
  values ((date_trunc('month', now()) - interval '3 months')::date, '{30000,30000,30000}', '{100,100,100,100,100,100,100}', 32, true);
reset role;
create temp table q as select t.id, t.debut, (t.debut + interval '3 months')::date - 1 as fin from primes_trimestres t join employees e on e.owner_id = t.owner_id and e.first_name = 'Boss' and e.last_name = 'P';
grant select on q to public;
select pg_temp.verifier((select round(sum(objectif)) from primes_base((select id from q))) = 90000, 'Objectif : la somme des jours fait l''objectif du trimestre');

-- Sous l'objectif
insert into primes_jours (trimestre_id, owner_id, jour, ventes) select q.id, 'abababab-0000-0000-0000-000000000001', b.jour, round(b.objectif * 0.98, 2) from q, primes_base(q.id) b;
select pg_temp.verifier((primes_cagnotte(id, fin)->>'brut')::numeric = 0, 'Sous l''objectif : cagnotte à zéro') from q;
insert into primes_defis (trimestre_id, owner_id, nom, periode, quantite, montant, pour) select id, 'abababab-0000-0000-0000-000000000001', 'Formules', 't', 10, 30, 'salle' from q;
update primes_jours set quantites = jsonb_build_object((select id from primes_defis where nom = 'Formules')::text, 1) where trimestre_id = (select id from q);
select pg_temp.verifier((select d.gagnes from primes_defis_etat(q.id, q.fin) d) = 1 and (primes_cagnotte(id, fin)->>'brut')::numeric = 0, 'Sous l''objectif : défi gagné, mais rien à verser') from q;

-- +10 % : marge en plus = 9000 × 67 % = 6030 ; cagnotte = 6030 × 50 % / 1,5 = 2010 ; défi 30 €
update primes_jours j set ventes = b.objectif * 1.1 from q, primes_base(q.id) b where j.trimestre_id = q.id and b.jour = j.jour;
select pg_temp.verifier((primes_cagnotte(id, fin)->>'brut')::numeric between 2039.9 and 2040.1, format('+10 %% : cagnotte de 2 010 € + défi de 30 € (%s)', primes_cagnotte(id, fin)->>'brut')) from q;
select pg_temp.verifier((select sum(total) from primes_parts(id, fin)) between 2039.9 and 2040.1, 'Parts : la somme des parts fait la cagnotte') from q;
select pg_temp.verifier((select count(*) from primes_parts(id, fin)) = 2, 'Parts : la direction n''est pas dans le partage') from q;
select pg_temp.verifier((select abs(max(equipe) - 2 * min(equipe)) < 0.05 from primes_parts(id, fin)), 'Parts : 19 h 30 touche la moitié de 39 h') from q;
-- plafond : défi énorme, jamais plus de 60 % de la marge
update primes_defis set montant = 50000 where nom = 'Formules';
select pg_temp.verifier((primes_cagnotte(id, fin)->>'brut')::numeric * 1.5 <= 6030 * 0.6 + 0.1, 'Plafond : le gérant garde toujours au moins 40 % de la marge en plus') from q;
update primes_defis set montant = 30 where nom = 'Formules';
-- objectifs cuisine et personnels
insert into primes_defis (trimestre_id, owner_id, nom, periode, quantite, montant, pour, sens, mode) select id, 'abababab-0000-0000-0000-000000000001', 'Coût des produits', 't', 30, 20, 'cuisine', 'max', 'releve' from q;
insert into primes_defis (trimestre_id, owner_id, nom, periode, quantite, montant, pour, sens) select id, 'abababab-0000-0000-0000-000000000001', 'Plats renvoyés', 't', 100, 20, 'cuisine', 'max' from q;
insert into primes_defis (trimestre_id, owner_id, nom, periode, quantite, montant, pour, employe_id) select q.id, 'abababab-0000-0000-0000-000000000001', 'Secret de Lea', 't', 90, 10, 'employe', e.id from q, employees e where e.first_name = 'Lea' and e.last_name = 'P';
update primes_jours set quantites = quantites || jsonb_build_object((select id from primes_defis where nom = 'Coût des produits')::text, case when jour = (select fin from q) then 29.5 else 33 end, (select id from primes_defis where nom = 'Plats renvoyés')::text, 1) where trimestre_id = (select id from q);
select pg_temp.verifier((select d.gagne and d.fait = 29.5 from primes_defis_etat(id, fin) d where d.nom = 'Coût des produits'), 'Cuisine : le dernier chiffre relevé compte, cible non dépassée = gagné') from q;
select pg_temp.verifier((select not d.gagne from primes_defis_etat(id, fin - 1) d where d.nom = 'Plats renvoyés') and (select d.gagne from primes_defis_etat(id, fin) d where d.nom = 'Plats renvoyés'), 'Cuisine : « ne pas dépasser » se gagne seulement en fin de période') from q;
update primes_jours set quantites = quantites - (select id from primes_defis where nom = 'Plats renvoyés')::text where jour = (select debut + 3 from q);
select pg_temp.verifier((select not d.gagne from primes_defis_etat(id, fin) d where d.nom = 'Plats renvoyés'), 'Cuisine : un jour non noté, pas de gain automatique') from q;
select pg_temp.verifier((select min(p.defis) filter (where p.nom like 'Lea%') = 10 and min(p.defis) filter (where p.nom like 'Paul%') = 30 from primes_parts(id, fin) p), 'Cuisine : payé à la cuisine seulement, au prorata des heures') from q;
insert into requests (owner_id, employee_id, type, date_from, date_to, status) select e.owner_id, e.id, 'conges', q.debut, q.debut + 29, 'acceptee' from q, employees e where e.first_name = 'Lea' and e.last_name = 'P';
select pg_temp.verifier((select d.cible between 55 and 62 from primes_defis_etat(id, fin) d where d.nom = 'Secret de Lea'), 'Personnel : cible réduite en proportion des absences') from q;
delete from requests where employee_id in (select id from employees where first_name = 'Lea' and last_name = 'P');
update primes_jours set quantites = quantites || jsonb_build_object((select id from primes_defis where nom = 'Secret de Lea')::text, 1);
select pg_temp.verifier((select min(p.defis) filter (where p.nom like 'Lea%') = 15 and min(p.defis) filter (where p.nom like 'Paul%') = 30 from primes_parts(id, fin) p), 'Personnel : payé à ce salarié seulement') from q;
-- un mauvais jour fait redescendre
update primes_jours set ventes = 0 where trimestre_id = (select id from q) and jour = (select fin from q);
select pg_temp.verifier((primes_cagnotte(id, fin)->>'brut')::numeric < (primes_cagnotte(id, fin - 1)->>'brut')::numeric, 'Mauvais jour : la cagnotte redescend') from q;
update primes_jours j set ventes = b.objectif * 1.1 from q, primes_base(q.id) b where j.trimestre_id = q.id and b.jour = j.jour;
-- achats plus chers
update primes_trimestres set cout_reel = 40 where id = (select id from q);
select pg_temp.verifier((primes_cagnotte(id, fin)->>'brut')::numeric = 0, 'Achats plus chers que prévu : la cagnotte baisse aussi') from q;
update primes_trimestres set cout_reel = null where id = (select id from q);

-- Retards : Paul, deux retards le 1er mois (un toléré)
insert into shifts (owner_id, employee_id, day, start_time, end_time) select e.owner_id, e.id, q.debut + g, '10:00', '15:00' from q, employees e, generate_series(3, 5) g where e.first_name = 'Paul' and e.last_name = 'P';
insert into pointages (owner_id, employee_id, day, start_at, end_at)
  select e.owner_id, e.id, q.debut + g, ((q.debut + g) + time '10:00' + case g when 5 then interval '3 minutes' else interval '20 minutes' end) at time zone 'Europe/Paris', ((q.debut + g) + time '15:00') at time zone 'Europe/Paris'
  from q, employees e, generate_series(3, 5) g where e.first_name = 'Paul' and e.last_name = 'P';
select pg_temp.verifier((select count(*) from primes_retards(id, fin)) = 2, 'Retards : 20 min comptées, 3 min tolérées') from q;
select pg_temp.verifier((select mois_ok from primes_parts(id, fin) where nom like 'Paul%') = '{f,t,t}', 'Ponctualité : le mois à 2 retards est perdu, les autres gagnés') from q;
insert into primes_justifies (pointage_id, owner_id) select pointage_id, 'abababab-0000-0000-0000-000000000001' from q, primes_retards(q.id, q.fin) limit 1;
select pg_temp.verifier((select mois_ok from primes_parts(id, fin) where nom like 'Paul%') = '{t,t,t}', 'Ponctualité : un retard justifié ne compte pas') from q;

-- Droits
set role authenticated;
select set_config('test.uid', 'abababab-0000-0000-0000-0000000000a1', false);
do $$ declare r jsonb; begin
  r := primes_moi();
  perform pg_temp.verifier(r->'moi'->>'nom' = 'Paul P.' and r::text !~ '(Lea|Secret)', 'Salarié : voit sa part, rien sur ses collègues ni leurs objectifs');
  perform pg_temp.verifier(not (r->'cagnotte' ? 'marge'), 'Salarié : ne voit pas la marge');
end $$;
select pg_temp.verifier((select count(*) from primes_trimestres) + (select count(*) from primes_jours) = 0, 'Salarié : aucun accès direct aux ventes et réglages');
select pg_temp.refuse(format('select primes_gerant(%L)', id), 'Salarié : écran gérant refusé') from q;
select pg_temp.refuse(format('select * from primes_parts(%L, %L)', id, fin), 'Salarié : calcul des parts refusé') from q;
select set_config('test.uid', 'abababab-0000-0000-0000-0000000000a2', false);
select pg_temp.refuse(format('select primes_gerant(%L)', id), 'Manager : écran gérant refusé (parts de tous)') from q;
select set_config('test.uid', 'abababab-0000-0000-0000-000000000002', false);
select pg_temp.refuse(format('select primes_gerant(%L)', id), 'Étanchéité : un autre établissement est refusé') from q;
select pg_temp.refuse(format('insert into primes_jours (trimestre_id, jour, ventes) values (%L, %L, 1)', id, debut), 'Étanchéité : pas d''écriture chez un autre') from q;

-- Clôture
select set_config('test.uid', 'abababab-0000-0000-0000-000000000001', false);
select pg_temp.refuse(format('select primes_cloturer(%L)', id), 'Clôture : refusée sans le coût de l''inventaire') from q;
update primes_trimestres set cout_reel = 32;
update primes_jours set ventes = null where jour = (select debut + 10 from q);
select pg_temp.refuse(format('select primes_cloturer(%L)', id), 'Clôture : refusée s''il manque un jour') from q;
update primes_jours set ventes = 1100 where jour = (select debut + 10 from q);
select primes_cloturer(id) from q;
select pg_temp.refuse('update primes_jours set ventes = 9999', 'Clôture : ventes figées');
select pg_temp.refuse('update primes_trimestres set part = 90', 'Clôture : réglages figés');
select pg_temp.refuse('update primes_trimestres set cloture_le = null', 'Clôture : pas de réouverture détournée');
select pg_temp.verifier(jsonb_array_length(primes_gerant(id)->'parts') = 2, 'Clôture : montants gardés') from q;
select primes_cloturer(id, false) from q;
select pg_temp.verifier((select cloture_le is null from primes_trimestres), 'Clôture : réouverture possible');

-- Trimestre en cours sur la tablette
insert into primes_trimestres (debut, objectifs, publie, montrer_ca) values (date_trunc('month', now() at time zone 'Europe/Paris')::date, '{30000,30000,30000}', true, false);
select pg_temp.refuse('insert into primes_trimestres (debut, objectifs) values ((date_trunc(''month'', now()) + interval ''1 month'')::date, ''{1,1,1}'')', 'Dates : pas deux trimestres qui se chevauchent');
create temp table j as select public.creer_pointeuse('Test') as jeton;
do $$ declare r jsonb; begin
  r := primes_pointeuse((select jeton from j), (select id from employees where first_name = 'Paul'));
  perform pg_temp.verifier(r is not null and not (r ? 'moi') and r->>'objectif_jour' is null and not (r->'cagnotte' ? 'avance'), 'Tablette : cagnotte sans part personnelle, ventes cachées si demandé');
  perform pg_temp.verifier(primes_pointeuse('faux', (select id from employees where first_name = 'Paul')) is null, 'Tablette : rien sans jeton valable');
end $$;
reset role;
