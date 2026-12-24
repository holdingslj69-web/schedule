-- Tests Schedule v29 : GPS du restaurant. Base LOCALE de test uniquement.
\set ON_ERROR_STOP 1
set client_min_messages = notice;
create or replace function pg_temp.verifier(p_cond boolean, p_motif text) returns void language plpgsql as $$
begin if p_cond is not true then raise exception 'ÉCHEC : %', p_motif; end if; raise notice 'OK  %', p_motif; end $$;
create or replace function pg_temp.refuse(p_sql text, p_motif text) returns void language plpgsql as $$
declare ok boolean := false; begin begin execute p_sql; exception when others then ok := true; end; perform pg_temp.verifier(ok, p_motif); end $$;
insert into auth.users (id, email) values ('a9a9a9a9-0000-0000-0000-000000000001', 'gerant.g@exemple.fr'), ('a9a9a9a9-0000-0000-0000-0000000000a1', 'zoe@exemple.fr') on conflict do nothing;
set role authenticated;
select set_config('test.uid', 'a9a9a9a9-0000-0000-0000-000000000001', false);
select public.etablissement_creer('Chez G', '2026-12-15', '2026-12-15', false);
insert into employees (first_name, last_name, user_id, access_level, role, weekly_hours) values ('Zoé', 'G', 'a9a9a9a9-0000-0000-0000-0000000000a1', 'employe', 'salle', 39);
select pg_temp.verifier(gps_etat()->'annee' = 'null'::jsonb and (gps_etat()->'marge'->>'taux')::numeric = .67, 'Sans année : rien d''inventé, marge du business plan 67 %');
-- Année commencée il y a 3 mois, mois égaux, dimanche fermé
insert into primes_annees (debut, objectif, point_mort, saison, poids) values ((date_trunc('month', now() at time zone 'Europe/Paris') - interval '3 months')::date, 580000, 530000, array_fill(100, array[12]), '{100,100,100,100,150,150,0}');
select primes_annee_appliquer(id, true) from primes_annees;
reset role;
create temp table g as select id, debut, (now() at time zone 'Europe/Paris')::date as j from primes_annees where owner_id = 'a9a9a9a9-0000-0000-0000-000000000001'; grant select on g to public;
create temp table r0 as select r.* from g, gps_route(g.id) r; grant select on r0 to public;
select pg_temp.verifier((select round(sum(objectif)) = 580000 and round(sum(point_mort)) = 530000 and count(*) in (365, 366) from r0), 'Route : la somme des jours fait 580 000 € et 530 000 €');
select pg_temp.verifier((select sum(objectif) = 0 from r0 where extract(isodow from jour) = 7) and (select max(objectif) > 1.49 * min(objectif) from r0 where extract(isodow from jour) in (4, 5) and date_trunc('month', jour) = (select debut from g)), 'Route : fermé le dimanche, vendredi plus fort que jeudi');
select pg_temp.verifier((select max(abs(b.objectif - r.objectif)) < 1.5 from primes_trimestres t cross join lateral primes_base(t.id) b join r0 r on r.jour = b.jour where t.owner_id = 'a9a9a9a9-0000-0000-0000-000000000001'), 'Primes : même objectif du jour que la route');
-- Vacances et événements : le mois ne change pas, les jours si
update primes_annees set facteurs = jsonb_build_object((select (jour)::text from r0 where objectif > 0 and jour > (select j from g) + 40 order by jour limit 1), 1.5) where id = (select id from g);
select pg_temp.verifier((select max(r.objectif / nullif(r0.objectif, 0)) > 1.3 and abs(sum(r.objectif) - 580000) < 1 from g, gps_route(g.id) r join r0 using (jour)), 'Événement : le jour monte, l''année ne change pas');
update primes_annees set facteurs = '{}' where id = (select id from g);
update primes_trimestres set publie = true where owner_id = 'a9a9a9a9-0000-0000-0000-000000000001' and debut <= (select j from g);
create temp table t0 as select id, objectifs, publie from primes_trimestres where owner_id = 'a9a9a9a9-0000-0000-0000-000000000001'; grant select on t0 to public;

set role authenticated;
-- Embauche : 2 600 € par mois dès aujourd'hui
create temp table e as select gps_essayer(id, jsonb_build_object('type', 'embauche', 'montant', 2600, 'par', 'mois')) x, debut, j from g;
select pg_temp.verifier((select abs((x->'decision'->>'effet')::numeric - 2600 * ((debut + interval '1 year')::date - j) / (365 / 12.0) / .67) < 1 from e), 'Embauche : coût des mois restants ÷ 0,67');
select pg_temp.verifier((select (x->>'annee_pleine')::numeric = round(2600 * 12 / .67) from e), 'Embauche : effet sur une année pleine');
select pg_temp.verifier((select (x->'apres'->>'objectif')::numeric - (x->'apres'->>'point_mort')::numeric = 50000 from e), 'Embauche : l''écart de 50 000 € est gardé');
select pg_temp.verifier((select (x->'apres'->>'par_jour')::numeric > (x->'avant'->>'par_jour')::numeric from e) and (select count(*) = 0 from gps_decisions), 'Essai : plus à faire par jour, rien d''enregistré');
create temp table dd as select gps_decider(id, jsonb_build_object('type', 'embauche', 'nom', 'Cuisinier', 'montant', 2600)) id from g;
reset role; grant select on dd to public;
select pg_temp.verifier((select max(abs(r.objectif - r0.objectif)) < .01 from g, gps_route(g.id) r join r0 using (jour) where r.jour < g.j), 'Embauche : les jours passés ne bougent pas');
select pg_temp.verifier((select bool_and(t.objectifs = t0.objectifs) from primes_trimestres t join t0 using (id) where t0.publie) and (select bool_and((select sum(o) from unnest(t.objectifs) o) > (select sum(o) from unnest(t0.objectifs) o)) from primes_trimestres t join t0 using (id) where not t0.publie), 'Primes : trimestre annoncé inchangé, trimestres suivants relevés');
set role authenticated;
select gps_annuler(id) from dd;
select pg_temp.verifier((select max(abs(t.objectifs[k] - t0.objectifs[k])) <= 2 from primes_trimestres t join t0 using (id), generate_series(1, 3) k), 'Annuler : tout revient comme avant');
-- Coup dur, fermeture, charge en moins
select pg_temp.verifier((select (gps_essayer(id, '{"type":"coup_dur","montant":4000,"par":"fois"}')->'decision'->>'effet')::numeric = round(4000 / .67) from g), 'Coup dur : 4 000 € à payer = 5 970 € de ventes');
create temp table f as select gps_essayer(id, jsonb_build_object('type', 'fermeture', 'debut', j + 40, 'fin', j + 44)) x from g;
select pg_temp.verifier((select x->'apres'->>'objectif' = x->'avant'->>'objectif' and (x->'apres'->>'par_jour')::numeric > (x->'avant'->>'par_jour')::numeric from f), 'Fermeture : même objectif, les autres jours montent');
select gps_decider(id, jsonb_build_object('type', 'fermeture', 'debut', j + 40, 'fin', j + 44)) from g;
reset role;
select pg_temp.verifier((select sum(r.objectif) = 0 from g, gps_route(g.id) r where r.jour between g.j + 40 and g.j + 44) and (select sum(b.objectif) = 0 from primes_trimestres t cross join lateral primes_base(t.id) b, g where t.owner_id = 'a9a9a9a9-0000-0000-0000-000000000001' and b.jour between g.j + 40 and g.j + 44), 'Fermeture : rien à faire ces jours-là, dans la route et les primes');
set role authenticated;
select gps_annuler(id) from gps_decisions;
select pg_temp.verifier((select (gps_essayer(id, '{"type":"economie","montant":500}')->'decision'->>'effet')::numeric < 0 from g), 'Charge en moins : l''objectif baisse');
select pg_temp.refuse('select gps_essayer(id, ''{"type":"embauche"}'') from g', 'Sans montant : refusé');
select pg_temp.refuse('select gps_essayer(id, ''{"type":"embauche","montant":100,"debut":"2050-01-01"}'') from g', 'Date hors de l''année : refusée');
-- Couleurs : pile à l'objectif, puis entre les deux, puis sous le point mort
reset role;
insert into primes_jours (trimestre_id, owner_id, jour, ventes) select t.id, t.owner_id, b.jour, b.objectif from primes_trimestres t cross join lateral primes_base(t.id) b, g where t.owner_id = 'a9a9a9a9-0000-0000-0000-000000000001' and b.jour < g.j and b.objectif > 0;
set role authenticated;
select pg_temp.verifier((select x->>'etat' = 'vert' and (x->>'plus_par_jour')::numeric < 5 and (x->>'oublis')::int = 0 and abs((x->>'arrivee')::numeric - 580000) < 300 from (select gps_etat() x) y), 'Vert : à l''objectif, arrivée prévue 580 000 €');
update primes_jours set ventes = ventes * .95;
select pg_temp.verifier((select x->>'etat' = 'orange' and (x->>'plus_par_jour')::numeric > 0 from (select gps_etat() x) y), 'Orange : 5 % sous l''objectif, au-dessus du point mort');
select pg_temp.verifier((select abs(sum((q->>'f')::numeric - (q->>'o')::numeric) - ((x->>'attendu')::numeric - (x->>'vendu')::numeric)) < 40 from (select gps_etat() x) y, jsonb_array_elements(x->'jours') q where q ? 'f' group by x), 'Rattrapage : le retard est réparti en entier');
update primes_jours set ventes = ventes * .9;
select pg_temp.verifier(gps_etat()->>'etat' = 'rouge', 'Rouge : sous le point mort');
-- Droits
select set_config('test.uid', 'a9a9a9a9-0000-0000-0000-0000000000a1', false);
select pg_temp.refuse('select gps_etat()', 'Salarié : GPS refusé');
select pg_temp.refuse('select gps_decider(id, ''{"type":"coup_dur","montant":1}'') from g', 'Salarié : ne décide rien');
select pg_temp.verifier((select count(*) = 0 from gps_decisions), 'Salarié : ne voit aucune décision');
select set_config('test.uid', 'abababab-0000-0000-0000-000000000002', false);
select pg_temp.refuse('select gps_essayer(id, ''{"type":"coup_dur","montant":1}'') from g', 'Étanchéité : un autre établissement est refusé');
reset role;
