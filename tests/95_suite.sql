-- Tests v30 : modules de la suite, paiements, aide, console. Base LOCALE de test uniquement.
\set ON_ERROR_STOP 1
set client_min_messages = notice;
create or replace function pg_temp.verifier(p_cond boolean, p_motif text) returns void language plpgsql as $$
begin if p_cond is not true then raise exception 'ÉCHEC : %', p_motif; end if; raise notice 'OK  %', p_motif; end $$;
create or replace function pg_temp.refuse(p_sql text, p_comme text, p_motif text) returns void language plpgsql as $$
declare e text := ''; begin
  begin execute p_sql; exception when others then e := sqlerrm; end;
  perform pg_temp.verifier(e ilike p_comme, p_motif || case when e ilike p_comme then '' else ' (reçu : ' || coalesce(nullif(e, ''), 'accepté') || ')' end);
end $$;
reset role;
insert into auth.users (id, email) values ('c1c1c1c1-0000-0000-0000-000000000001', 'gerant.c@exemple.fr'), ('d1d1d1d1-0000-0000-0000-000000000002', 'gerant.d@exemple.fr'),
  ('e1e1e1e1-0000-0000-0000-000000000003', 'editeur@exemple.fr'), ('c1c1c1c1-0000-0000-0000-0000000000a1', 'salarie.c@exemple.fr') on conflict do nothing;
select set_config('request.jwt.claims', '{"aal":"aal1"}', false);
set role authenticated;
select set_config('test.uid', 'c1c1c1c1-0000-0000-0000-000000000001', false);
select public.etablissement_creer('Chez C', '2026-12-15', '2026-12-15', false);
insert into employees (first_name, last_name, user_id, salaire_brut) values ('Chloé', 'Secrète', 'c1c1c1c1-0000-0000-0000-0000000000a1', 2345);
insert into shifts (employee_id, day, start_time, end_time) select id, current_date, '10:00', '15:00' from employees where first_name = 'Chloé';
select set_config('test.uid', 'd1d1d1d1-0000-0000-0000-000000000002', false);
select public.etablissement_creer('Chez D', '2026-12-15', '2026-12-15', false);

-- Modules
select pg_temp.verifier((select count(*) = 1 and bool_and((x->>'ouvert')::boolean) from json_array_elements(public.mes_modules()) x), 'Modules : pendant l''essai, seuls les modules en vente sont ouverts');
select pg_temp.refuse('select public.suite_paiement(''x'',''x'',auth.uid(),array[''schedule''],'''',current_date+30)', '%permission denied%', 'Paiement : un client ne peut pas s''activer lui-même');
reset role;
select pg_temp.verifier(public.module_ok(null, 'schedule') is false and public.module_ok('d1d1d1d1-0000-0000-0000-000000000002', 'caisse') is false, 'Modules : inconnu ou sans restaurant = fermé (la caisse n''est pas vendue)');
select pg_temp.verifier(public.suite_paiement('evt_1', 'invoice.paid', 'd1d1d1d1-0000-0000-0000-000000000002', array['schedule', 'hygiene'], 'sub_1', current_date + 30) = 'actif', 'Paiement : activation automatique');
select pg_temp.verifier(public.suite_paiement('evt_1', 'invoice.paid', 'd1d1d1d1-0000-0000-0000-000000000002', array['schedule'], 'sub_1', current_date + 400) = 'deja_traite'
  and (select actif_jusqu = current_date + 30 from etablissements where owner_id = 'd1d1d1d1-0000-0000-0000-000000000002'), 'Paiement : le même avis Stripe ne compte qu''une fois');
select public.suite_paiement('evt_0', 'invoice.paid', 'd1d1d1d1-0000-0000-0000-000000000002', array['schedule'], 'sub_1', current_date + 5);
select pg_temp.verifier((select actif_jusqu = current_date + 30 from etablissements where owner_id = 'd1d1d1d1-0000-0000-0000-000000000002'), 'Paiement : un avis arrivé en retard ne raccourcit jamais l''abonnement');
select pg_temp.verifier(public.module_ok('d1d1d1d1-0000-0000-0000-000000000002', 'hygiene') and not public.module_ok('d1d1d1d1-0000-0000-0000-000000000002', 'brigade'), 'Modules : ouvert seulement ce qui est payé');
select pg_temp.verifier(public.suite_arret('sub_1', true) = 2 and public.module_ok('d1d1d1d1-0000-0000-0000-000000000002', 'hygiene'), 'Arrêt : l''accès continue jusqu''à la date payée');
update suite_abonnements set actif_jusqu = current_date - 8 where module = 'hygiene';
select pg_temp.verifier(not public.module_ok('d1d1d1d1-0000-0000-0000-000000000002', 'hygiene') and public.module_ok('d1d1d1d1-0000-0000-0000-000000000002', 'schedule'), 'Fin : fermé 7 jours après la date payée, sans toucher aux autres modules');
select pg_temp.refuse('select public.suite_paiement(''evt_9'',''x'',''d1d1d1d1-0000-0000-0000-000000000002'',array[''caisse''],'''',current_date+30)', 'Module inconnu%', 'Paiement : module inconnu refusé');

-- Aide
set role authenticated;
select set_config('test.uid', 'c1c1c1c1-0000-0000-0000-000000000001', false);
select public.support_ouvrir('schedule', 'Le planning ne s''imprime pas', 'Bonjour, rien ne sort.', 'bloquant', '{"version":"1.66"}');
select pg_temp.verifier(json_array_length(public.support_mes_demandes()->'demandes') = 1, 'Aide : le gérant voit sa demande');
select set_config('test.uid', 'd1d1d1d1-0000-0000-0000-000000000002', false);
select pg_temp.verifier(json_array_length(public.support_mes_demandes()->'demandes') = 0, 'Aide : un autre restaurant ne la voit pas');
select set_config('test.uid', 'c1c1c1c1-0000-0000-0000-0000000000a1', false);
select pg_temp.refuse('select public.support_mes_demandes()', 'Réservé%', 'Aide : un salarié ne voit pas les demandes');
select pg_temp.refuse('select public.support_acces_ouvrir(24)', 'Seul le gérant%', 'Dépannage : un salarié ne peut pas l''autoriser');

-- Console
select set_config('request.jwt.claims', '{"aal":"aal2"}', false);
select set_config('test.uid', 'c1c1c1c1-0000-0000-0000-000000000001', false);
select pg_temp.refuse('select public.console_tableau()', 'Console réservée%', 'Console : fermée à un client, même avec double authentification');
select pg_temp.refuse('select public.console_repondre(gen_random_uuid(), ''x'')', 'Console réservée%', 'Console : un client ne peut pas répondre à la place du support');
select pg_temp.refuse('select public.editeur_ajouter(''gerant.c@exemple.fr'')', '%permission denied%', 'Console : personne ne peut s''y ajouter depuis l''appli');
reset role; select public.editeur_ajouter('editeur@exemple.fr'); set role authenticated;
select set_config('test.uid', 'e1e1e1e1-0000-0000-0000-000000000003', false);
select set_config('request.jwt.claims', '{"aal":"aal1"}', false);
select pg_temp.refuse('select public.console_tableau()', 'Double authentification%', 'Console : mot de passe seul insuffisant');
select set_config('request.jwt.claims', '{"aal":"aal2"}', false);
select pg_temp.verifier(json_array_length(public.console_tableau()->'clients') >= 2 and json_array_length(public.console_tableau()->'tickets') = 1, 'Console : clients et demandes visibles');
select pg_temp.verifier(public.console_tableau()::text not like '%Chloé%', 'Console : aucun nom de salarié dans la liste');
select pg_temp.refuse('select public.console_diagnostic(''c1c1c1c1-0000-0000-0000-000000000001'')', 'Le client n''a pas autorisé%', 'Dépannage : impossible sans l''accord du client');
select set_config('test.uid', 'c1c1c1c1-0000-0000-0000-000000000001', false);
select pg_temp.refuse('select public.support_acces_ouvrir(100)', 'Durée%', 'Dépannage : 72 heures au maximum');
select public.support_acces_ouvrir(24);
select set_config('test.uid', 'e1e1e1e1-0000-0000-0000-000000000003', false);
do $$ declare t text; n bigint; begin
  foreach t in array array['suite_abonnements', 'suite_modules', 'suite_avis_stripe', 'suite_editeurs', 'support_tickets', 'support_messages', 'support_acces', 'support_journal'] loop
    begin execute format('select count(*) from public.%I', t) into n; exception when insufficient_privilege then n := 0; end;
    perform pg_temp.verifier(n = 0, 'Table ' || t || ' : aucune lecture directe'); end loop;
end $$;
create temp table diag as select public.console_diagnostic('c1c1c1c1-0000-0000-0000-000000000001')::text as t;
select pg_temp.verifier(t like '%Chloé%' and t not like '%2345%' and t not like '%Secrète%' and t not like '%hash%', 'Dépannage : planning visible, jamais le salaire, le nom de famille ni les codes') from diag;
select pg_temp.refuse('select public.console_diagnostic(''d1d1d1d1-0000-0000-0000-000000000002'')', 'Le client n''a pas autorisé%', 'Dépannage : l''accord d''un client n''ouvre pas un autre');
select public.console_repondre((public.console_tableau()->'tickets'->0->>'id')::uuid, 'Bonjour, c''est réparé.', 'regle');
select set_config('test.uid', 'c1c1c1c1-0000-0000-0000-000000000001', false);
select pg_temp.verifier(public.support_mes_demandes()::text like '%réparé%' and json_array_length(public.support_mes_demandes()->'passages') = 1, 'Aide : le client voit la réponse et chaque passage du support');
select public.support_acces_retirer();
select set_config('test.uid', 'e1e1e1e1-0000-0000-0000-000000000003', false);
select pg_temp.refuse('select public.console_diagnostic(''c1c1c1c1-0000-0000-0000-000000000001'')', 'Le client n''a pas autorisé%', 'Dépannage : accès retiré par le client = fermé tout de suite');
select public.console_abonnement('c1c1c1c1-0000-0000-0000-000000000001', 'prolonger_essai', '15');
reset role;
select pg_temp.verifier((select essai_jusqu = current_date + 45 from etablissements where owner_id = 'c1c1c1c1-0000-0000-0000-000000000001'), 'Console : essai prolongé');
select pg_temp.refuse('delete from public.support_journal', 'Journal du support%', 'Journal : ineffaçable');
do $$ declare n int; begin
  update etablissements set statut = 'interne' where owner_id = 'd1d1d1d1-0000-0000-0000-000000000002';
  perform pg_temp.verifier(public.module_ok('d1d1d1d1-0000-0000-0000-000000000002', 'brigade'), 'Le Bistrot (interne) : tout ouvert, sans abonnement');
end $$;
