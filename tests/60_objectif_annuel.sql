-- =====================================================================
-- Tests Schedule v26 : objectif de l'année. Base LOCALE de test uniquement.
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
insert into auth.users (id, email) values ('acacacac-0000-0000-0000-000000000001', 'gerant.r@exemple.fr'), ('acacacac-0000-0000-0000-0000000000a1', 'tom@exemple.fr') on conflict do nothing;
set role authenticated;
select set_config('test.uid', 'acacacac-0000-0000-0000-000000000001', false);
select public.etablissement_creer('Chez R', '2026-12-15', '2026-12-15', false);
insert into employees (first_name, last_name, user_id, access_level, role, weekly_hours) values ('Tom', 'R', 'acacacac-0000-0000-0000-0000000000a1', 'employe', 'salle', 39);

-- Année commencée il y a 3 mois : un trimestre fini, un en cours, deux à venir. Tous les mois et jours pareils.
select pg_temp.refuse('insert into primes_annees (debut, objectif, point_mort, saison) values (''2030-01-01'', 100, 200, array_fill(1, array[12]))', 'Année : objectif sous le point mort refusé');
insert into primes_annees (debut, objectif, point_mort, saison, poids) values ((date_trunc('month', now() at time zone 'Europe/Paris') - interval '3 months')::date, 600000, 480000, array_fill(100, array[12]), array_fill(100, array[7]));
select pg_temp.verifier(primes_annee_appliquer(id, true) = 4, 'Année : 4 trimestres créés') from primes_annees;
select pg_temp.verifier((select sum(o) from primes_trimestres t, unnest(t.objectifs) o) = 600000, 'Année : la somme des trimestres fait l''objectif');
-- saisonnalité
update primes_annees set saison = (select array_agg(case when g = extract(month from now() + interval '6 months') then 200 else 100 end order by g) from generate_series(1, 12) g);
select primes_annee_appliquer(id, true) from primes_annees;
select pg_temp.verifier((select max(o) between 1.99 * min(o) and 2.01 * min(o) from primes_trimestres t, unnest(t.objectifs) o), 'Saison : un mois deux fois plus fort a un objectif double');
update primes_annees set saison = array_fill(100, array[12]);
select primes_annee_appliquer(id, true) from primes_annees;
update primes_trimestres set publie = true where debut <= now();

-- 1er trimestre raté de 30 000 € : réparti sur les 2 trimestres qui peuvent encore changer
insert into primes_jours (trimestre_id, jour, ventes) select t.id, d::date, 120000.0 / ((t.debut + interval '3 months')::date - t.debut)
  from (select * from primes_trimestres order by debut limit 1) t, generate_series(t.debut, t.debut + interval '3 months' - interval '1 day', interval '1 day') d;
select primes_annee_appliquer(id) from primes_annees;
create temp table tot as select row_number() over (order by debut) as n, id, (select sum(o) from unnest(objectifs) o) as obj from primes_trimestres;
select pg_temp.verifier((select array_agg(round(obj / 1000) order by n) from tot) = '{150,150,165,165}', 'Retard : 30 000 € reportés sur les trimestres suivants, celui en cours ne bouge pas');
select pg_temp.verifier((select sum(case when n = 1 then 120000 else obj end) from tot) between 599990 and 600010, 'Retard : l''année fait toujours 600 000 €');
-- très en avance : jamais sous le point mort (480 000 / 4 = 120 000)
update primes_jours set ventes = ventes * 3;
select primes_annee_appliquer(id) from primes_annees;
select pg_temp.verifier((select min((select sum(o) from unnest(t.objectifs) o)) from primes_trimestres t) between 119999 and 120001, 'Avance : l''objectif baisse, mais jamais sous le point mort');

-- Jour par jour dans le trimestre en cours
reset role;
create temp table c as select id, debut from primes_trimestres where owner_id = 'acacacac-0000-0000-0000-000000000001' and debut = date_trunc('month', now() at time zone 'Europe/Paris')::date;
create temp table auj as select (now() at time zone 'Europe/Paris')::date as j;
grant select on c, auj, tot to public;
select pg_temp.verifier((select max(abs(k.cap - b.objectif)) < 0.02 from primes_caps(c.id) k join primes_base(c.id) b on b.jour = k.jour), 'Jour : sans saisie, l''objectif du jour est celui de départ') from c;
insert into primes_jours (trimestre_id, owner_id, jour, ventes) select c.id, 'acacacac-0000-0000-0000-000000000001', auj.j, 0 from c, auj;
select pg_temp.verifier((select min(k.cap) > min(b.objectif) from primes_caps(c.id) k join primes_base(c.id) b on b.jour = k.jour where k.jour > auj.j), 'Jour : une journée ratée relève les jours suivants') from c, auj;
select pg_temp.verifier((select abs(sum(case when b.jour <= auj.j then coalesce(b.ventes, b.objectif) else k.cap end) - 150000) < 2 from primes_caps(c.id) k join primes_base(c.id) b on b.jour = k.jour), 'Jour : la somme fait toujours l''objectif du trimestre') from c, auj;
update primes_jours set ventes = 20000 where trimestre_id = (select id from c);
select pg_temp.verifier((select max(k.cap) < min(b.objectif) from primes_caps(c.id) k join primes_base(c.id) b on b.jour = k.jour where k.jour > auj.j), 'Jour : une très bonne journée allège les jours suivants') from c, auj;
select pg_temp.verifier((primes_cagnotte(c.id, auj.j)->>'objectif')::numeric = 150000, 'Cagnotte : toujours calculée sur l''objectif fixe du trimestre') from c, auj;

-- Droits et reprise
set role authenticated;
insert into primes_defis (trimestre_id, nom, periode, quantite, montant, pour) select id, 'Desserts', 'm', 10, 5, 'tous' from c;
select primes_reprendre(id) from tot where n = 3;
select pg_temp.verifier((select count(*) from primes_defis) = 2, 'Reprise : objectifs du trimestre d''avant copiés');
select pg_temp.refuse('select primes_reprendre(id) from tot where n = 3', 'Reprise : pas deux fois');
select set_config('test.uid', 'acacacac-0000-0000-0000-0000000000a1', false);
select pg_temp.verifier((select count(*) from primes_annees) = 0, 'Salarié : ne voit pas l''objectif de l''année');
select pg_temp.verifier(primes_moi()->>'objectif_jour' is not null and primes_moi()::text !~ '(point_mort|480000|600000)', 'Salarié : objectif du jour, sans le point mort ni l''année');
reset role;
create temp table an as select id from primes_annees where owner_id = 'acacacac-0000-0000-0000-000000000001';
grant select on an to public;
set role authenticated;
select pg_temp.refuse('select primes_annee(id) from an', 'Salarié : plan de l''année refusé');
select pg_temp.refuse('select primes_annee_appliquer(id) from an', 'Salarié : ne peut pas recalculer');
select set_config('test.uid', 'abababab-0000-0000-0000-000000000002', false);
select pg_temp.refuse('select primes_annee(id) from an', 'Étanchéité : un autre établissement est refusé');
reset role;
