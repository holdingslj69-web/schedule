-- Tests Schedule v22 : dossier du salarié. Base LOCALE de test uniquement (après 10_etancheite_commercial.sql).
\set ON_ERROR_STOP 1
set client_min_messages = notice;
create or replace function pg_temp.verifier(p_cond boolean, p_motif text) returns void language plpgsql as $$
begin
  if p_cond is not true then raise exception 'ÉCHEC : %', p_motif; end if;
  raise notice 'OK  %', p_motif;
end $$;
grant select, insert, update, delete on all tables in schema public to authenticated;
set role authenticated;
select set_config('test.uid', 'aaaaaaaa-0000-0000-0000-000000000001', false);
insert into dossier_documents (employee_id, code, phase, statut, signe_le)
  select id, 'contrat', 'embauche', 'signe', current_date from employees where first_name = 'Albert';
insert into dossier_documents (employee_id, code, phase, statut) select id, 'rgpd', 'embauche', 'imprime' from employees where first_name = 'Albert';
select pg_temp.verifier((select salarie from dossier_documents where code = 'contrat') = 'Albert A' and (select maj_par from dossier_documents where code = 'contrat') = 'Gérant',
  'Dossier : document enregistré avec le nom du salarié et l''auteur');
select public.dossier_valider((select id from employees where first_name = 'Albert'), 'embauche', true);
select pg_temp.verifier((select embauche_valide_le is not null from dossier_salaries), 'Dossier : embauche validée');
select pg_temp.verifier(public.acces_dossier_fichier('aaaaaaaa-0000-0000-0000-000000000001/x/contrat.pdf')
  and not public.acces_dossier_fichier('bbbbbbbb-0000-0000-0000-000000000002/x/contrat.pdf'), 'Dossier : scans rangés par établissement, inaccessibles aux autres');
-- B ne voit rien du dossier de A
select set_config('test.uid', 'bbbbbbbb-0000-0000-0000-000000000002', false);
select pg_temp.verifier((select count(*) from dossier_documents) = 0 and (select count(*) from dossier_salaries) = 0, 'Dossier : un autre établissement ne voit aucun document');
do $$ declare ok boolean; begin
  begin perform public.dossier_valider((select id from employees where first_name = 'Albert'), 'depart', true); ok := false; exception when others then ok := true; end;
  perform pg_temp.verifier(ok, 'Dossier : un autre établissement ne peut pas archiver le salarié');
end $$;
-- Un salarié ne voit pas les dossiers
select set_config('test.uid', 'aaaaaaaa-0000-0000-0000-0000000000a1', false);
select pg_temp.verifier((select count(*) from dossier_documents) = 0 and not public.acces_dossier_fichier('aaaaaaaa-0000-0000-0000-000000000001/x/contrat.pdf'),
  'Dossier : réservé au gérant et aux administrateurs (pas aux salariés)');
-- Départ validé : salarié archivé, documents conservés
select set_config('test.uid', 'aaaaaaaa-0000-0000-0000-000000000001', false);
insert into dossier_documents (employee_id, code, phase, statut, signe_le) select id, 'certificat', 'depart', 'signe', current_date from employees where first_name = 'Albert';
select public.dossier_valider((select id from employees where first_name = 'Albert'), 'depart', true);
select pg_temp.verifier((select not active from employees where first_name = 'Albert') and (select count(*) from dossier_documents) = 3,
  'Dossier : départ validé, salarié archivé, ses documents sont conservés');
reset role;
