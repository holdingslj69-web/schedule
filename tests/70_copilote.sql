-- =====================================================================
-- Tests Schedule v27 : Copilote. Base LOCALE de test uniquement.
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
create temp table auj as select (now() at time zone 'Europe/Paris')::date as j; grant select on auj to public;
create or replace function pg_temp.jour(d date) returns jsonb language sql as $$ select x from jsonb_array_elements(public.copilote_donnees(d, d)->'jours') x $$;
insert into auth.users (id, email) values ('adadadad-0000-0000-0000-000000000001', 'gerant.s@exemple.fr'), ('adadadad-0000-0000-0000-0000000000a1', 'mia@exemple.fr') on conflict do nothing;
create table if not exists public.brigade_docs (owner_id uuid, col text, id text, data jsonb);   -- table de Brigade (dépôt caisse)
grant select on public.brigade_docs to authenticated;
set role authenticated;
select set_config('test.uid', 'adadadad-0000-0000-0000-000000000001', false);
select public.etablissement_creer('Chez S', '2026-12-15', '2026-12-15', false);
insert into employees (first_name, last_name, user_id, access_level, role, weekly_hours) values ('Mia', 'S', 'adadadad-0000-0000-0000-0000000000a1', 'manager', 'salle', 39);
select pg_temp.verifier(jsonb_array_length(copilote_donnees(j - 10, j)->'jours') = 11 and copilote_donnees(j - 10, j)->'reglages' = 'null'::jsonb, 'Copilote : marche sans aucune donnée') from auj;

-- Sources des ventes, dans l'ordre : Brigade, Primes, Copilote
insert into copilote_ventes (jour, ventes) select j - k, 100 from auj, generate_series(1, 3) k;
insert into primes_trimestres (debut, objectifs) select (date_trunc('month', j - 2) - interval '1 month')::date, '{30000,30000,30000}' from auj;
insert into primes_jours (trimestre_id, jour, ventes) select t.id, j - k, 200 from auj, primes_trimestres t, generate_series(1, 2) k;
reset role;
insert into brigade_docs select 'adadadad-0000-0000-0000-000000000001', 'data/users/adadadad-0000-0000-0000-000000000001/inventaire/ventes', 'j' || (j - 1), jsonb_build_object('per', 'jour', 'd', j - 1, 'ht55', 10, 'ht10', 200, 'ht20', 90, 'couverts', 12) from auj;
insert into brigade_docs select 'adadadad-0000-0000-0000-000000000001', 'data/users/adadadad-0000-0000-0000-000000000001/inventaire/resume', to_char(j - 1, 'YYYY-MM'), jsonb_build_object('jours', jsonb_build_object((j - 1)::text, jsonb_build_object('ca', 300, 'mat', 96))) from auj;
insert into brigade_docs select 'adadadad-0000-0000-0000-000000000001', 'data/users/adadadad-0000-0000-0000-000000000001/compta/factures', 'f1', jsonb_build_object('d', j - 1, 'lignes', '[{"t":50},{"qb":2,"prix":10},{"t":"abc"}]'::jsonb) from auj;
insert into brigade_docs select 'abababab-0000-0000-0000-000000000002', 'data/users/adadadad-0000-0000-0000-000000000001/inventaire/ventes', 'x', jsonb_build_object('per', 'jour', 'd', j - 3, 'ht10', 999) from auj;
set role authenticated;
select pg_temp.verifier((pg_temp.jour(j - 1)->>'v')::numeric = 300 and pg_temp.jour(j - 1)->>'s' = 'brigade' and (pg_temp.jour(j - 1)->>'mat')::numeric = 96, 'Ventes : Brigade d''abord, avec le coût des produits') from auj;
select pg_temp.verifier((pg_temp.jour(j - 2)->>'v')::numeric = 200 and (pg_temp.jour(j - 2)->>'o')::numeric > 0, 'Ventes : sinon la saisie des Primes, avec l''objectif') from auj;
select pg_temp.verifier((pg_temp.jour(j - 3)->>'v')::numeric = 100, 'Ventes : sinon celles du Copilote (et jamais celles d''un autre établissement)') from auj;
select pg_temp.verifier(not (pg_temp.jour(j) ? 'v'), 'Ventes : rien d''inventé pour un jour non saisi') from auj;
select pg_temp.verifier((copilote_donnees(j - 1, j - 1)#>>'{achats,0,total}')::numeric = 70, 'Factures : total du mois, ligne illisible ignorée') from auj;

reset role;
insert into brigade_docs select 'adadadad-0000-0000-0000-000000000001', 'data/users/adadadad-0000-0000-0000-000000000001/compta/litiges', 'l1', jsonb_build_object('statut', 'avoir', 'avoir', 20, 'maj', extract(epoch from (j - 1 + time '12:00') at time zone 'Europe/Paris') * 1000) from auj;
set role authenticated;
select pg_temp.verifier((copilote_donnees(j - 1, j - 1)#>>'{achats,0,total}')::numeric = 50 and copilote_donnees(j - 1, j - 1)#>>'{achats,0,n}' = '1', 'Factures : avoirs reçus déduits') from auj;
select pg_temp.verifier(copilote_donnees(j, j)->>'tva' is null or copilote_donnees(j, j)#>>'{tva,source}' like 'Schedule%', 'TVA : pas de taux inventé avec trop peu de ventes') from auj;
reset role;
insert into brigade_docs select 'adadadad-0000-0000-0000-000000000001', 'data/users/adadadad-0000-0000-0000-000000000001/inventaire/ventes', 't' || k, jsonb_build_object('per', 'jour', 'd', j - k, 'ht10', 800, 'ht20', 200) from auj, generate_series(5, 40) k;
insert into brigade_docs select 'adadadad-0000-0000-0000-000000000001', 'data/users/adadadad-0000-0000-0000-000000000001/inventaire/resume', to_char(j - 60, 'YYYY-MM') || '', jsonb_build_object('jours', jsonb_build_object((j - 60)::text, jsonb_build_object('mat', 96, 'couv', 0.2))) from auj;
set role authenticated;
select pg_temp.verifier(abs((copilote_donnees(j, j)#>>'{tva,taux}')::numeric - 12) < 0.11, 'TVA : moyenne réelle des ventes, 80 % à 10 % et 20 % à 20 % font 12 %') from auj;
select pg_temp.verifier(not (pg_temp.jour(j - 60) ? 'mat'), 'Coût des produits : ignoré quand les fiches couvrent trop peu de ventes') from auj;
reset role;
insert into brigade_docs select 'adadadad-0000-0000-0000-000000000001', 'data/users/adadadad-0000-0000-0000-000000000001/inventaire/ventesProd', 'p' || k, jsonb_build_object('d', date_trunc('week', j)::date - 7 + k, 'items', '[{"p":"Cookie","c":"Desserts","q":4,"ht":12},{"p":"","q":3},{"p":"Tarte","q":"x"}]'::jsonb) from auj, generate_series(0, 2) k;
set role authenticated;
select pg_temp.verifier((select count(*) = 2 and max(x->>'q') filter (where x->>'p' = 'Cookie') = '12' from jsonb_array_elements(copilote_produits(j - 30, j)) x), 'Produits : quantités additionnées par semaine, lignes abîmées ignorées') from auj;
-- Météo
select copilote_meteo_activer(true);
select pg_temp.verifier(copilote_donnees(j, j)#>>'{reglages,valide}' = 'false', 'Activer la météo ne valide pas des charges à zéro') from auj;
update copilote_reglages set loyer = 1750, valide = true;
reset role;
select pg_temp.verifier((select count(*) from net.appels where url like 'https://api.met.no/%lat=45.77&lon=4.85') = 1 and (select headers->>'User-Agent' from net.appels where url like 'https://api.met.no/%') like '%le-bistrot.pages.dev%', 'Météo : une demande, position arrondie, appli identifiée');
select copilote_meteo_demander();
select pg_temp.verifier((select count(*) from net.appels where url like 'https://api.met.no/%') = 1, 'Météo : pas de demande répétée');
insert into net._http_response (id, status_code, headers, content) select id, 200, '{"Expires":"Wed, 23 Dec 2099 10:00:00 GMT","Last-Modified":"Wed, 23 Dec 2026 09:00:00 GMT"}',
  jsonb_build_object('properties', jsonb_build_object('timeseries', (select jsonb_agg(jsonb_build_object('time', to_char(((j + 1) + make_interval(hours => h)) at time zone 'Europe/Paris' at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
    'data', jsonb_build_object('instant', jsonb_build_object('details', jsonb_build_object('air_temperature', 5 + h)), 'next_1_hours', jsonb_build_object('summary', jsonb_build_object('symbol_code', 'rain'), 'details', jsonb_build_object('precipitation_amount', 0.5)),
      'next_6_hours', jsonb_build_object('summary', jsonb_build_object('symbol_code', 'rain'), 'details', jsonb_build_object('precipitation_amount', 3))))) from auj, generate_series(0, 23) h)))::text
  from net.appels where url like 'https://api.met.no/%';
set role authenticated;
select pg_temp.verifier((pg_temp.jour(j + 1)#>>'{m,t}')::numeric = 27 and (pg_temp.jour(j + 1)#>>'{m,p}')::numeric = 8 and pg_temp.jour(j + 1)#>>'{m,s}' = 'rain', 'Météo : résumé de 7 h à 22 h, sans compter la pluie deux fois') from auj;
reset role;
select pg_temp.verifier((select expire_le > '2099-01-01' and requete is null from copilote_meteo_appels where owner_id = 'adadadad-0000-0000-0000-000000000001'), 'Météo : l''heure d''expiration du service est respectée');
update copilote_meteo_appels set requete = 999, expire_le = now() where owner_id = 'adadadad-0000-0000-0000-000000000001';
insert into net._http_response (id, status_code, content) values (999, 200, 'pas du json');
select copilote_meteo_traiter();
select pg_temp.verifier((select erreur = 'réponse illisible' and expire_le > now() + interval '5 hours' from copilote_meteo_appels where owner_id = 'adadadad-0000-0000-0000-000000000001'), 'Météo : une réponse abîmée ne casse rien');

-- Droits
set role authenticated;
select set_config('test.uid', 'adadadad-0000-0000-0000-0000000000a1', false);
select pg_temp.verifier(copilote_meteo_jours(j, j + 3)->>'active' = 'true' and copilote_meteo_jours(j, j + 3)->'jours' ? (j + 1)::text and copilote_meteo_jours(j, j + 3)::text !~ 'loyer|ventes', 'Responsable : voit la météo du planning, et rien d''autre') from auj;
select pg_temp.refuse('select copilote_donnees(current_date, current_date)', 'Responsable : Copilote refusé (réservé au gérant et aux administrateurs)');
select pg_temp.refuse('select copilote_produits(current_date, current_date)', 'Responsable : ventes par produit refusées');
select pg_temp.refuse('select copilote_meteo_activer(true)', 'Responsable : ne peut pas activer la météo');
select pg_temp.verifier((select count(*) from copilote_ventes) + (select count(*) from copilote_reglages) = 0, 'Responsable : aucun accès direct');
select set_config('test.uid', 'abababab-0000-0000-0000-000000000002', false);
select pg_temp.verifier((select count(*) from copilote_ventes) = 0 and copilote_donnees(j - 3, j)::text !~ '"v"', 'Étanchéité : rien d''un autre établissement') from auj;
reset role;
