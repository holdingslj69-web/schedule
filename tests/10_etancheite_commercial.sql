-- =====================================================================
-- Tests Schedule : étanchéité entre établissements clients + version commerciale (v21). Base LOCALE de test uniquement.
-- =====================================================================
\set ON_ERROR_STOP 1
set client_min_messages = notice;
create or replace function pg_temp.verifier(p_cond boolean, p_motif text) returns void language plpgsql as $$
begin
  if p_cond is not true then raise exception 'ÉCHEC : %', p_motif; end if;
  raise notice 'OK  %', p_motif;
end $$;

-- Deux restaurants clients (A et B) et un salarié de A
insert into auth.users (id, email) values
  ('aaaaaaaa-0000-0000-0000-000000000001', 'gerant.a@exemple.fr'),
  ('bbbbbbbb-0000-0000-0000-000000000002', 'gerant.b@exemple.fr'),
  ('aaaaaaaa-0000-0000-0000-0000000000a1', 'salarie.a@exemple.fr')
on conflict do nothing;
grant select, insert, update, delete on all tables in schema public to authenticated;   -- comme Supabase : la sécurité vient des règles (RLS) et des fonctions

-- ------------------------------------------------------------------ Inscription
set role authenticated;
select set_config('test.uid', 'aaaaaaaa-0000-0000-0000-000000000001', false);
select pg_temp.verifier((public.mon_abonnement()->>'statut') = 'a_creer', 'Inscription : un nouveau compte doit d''abord créer son établissement');
do $$ declare ok boolean; begin
  begin perform public.etablissement_creer('Chez A', '', '2026-12-15', false); ok := false; exception when others then ok := true; end;
  perform pg_temp.verifier(ok, 'Inscription : refusée sans acceptation des conditions générales');
end $$;
select public.etablissement_creer('Chez A', '2026-12-15', '2026-12-15', false);
select pg_temp.verifier((public.mon_abonnement()->>'statut') = 'essai' and (public.mon_abonnement()->>'jours_restants')::int = 30,
  'Inscription : essai gratuit de 30 jours ouvert');
select pg_temp.verifier((public.etablissement_creer('Encore A', '2026-12-15', '2026-12-15', false)->>'deja')::boolean, 'Inscription : un seul établissement par compte');
insert into employees (first_name, last_name, user_id) values ('Alice', 'A', 'aaaaaaaa-0000-0000-0000-0000000000a1');
insert into employees (first_name, last_name) values ('Albert', 'A');
insert into shifts (employee_id, day, start_time, end_time) select id, current_date, '10:00', '15:00' from employees where first_name = 'Albert';
insert into reglages (owner_id, nom_etablissement, taux_charges) values (auth.uid(), 'Chez A', 30) on conflict (owner_id) do update set taux_charges = 31;

select set_config('test.uid', 'bbbbbbbb-0000-0000-0000-000000000002', false);
select public.etablissement_creer('Chez B', '2026-12-15', '2026-12-15', true);
insert into employees (first_name, last_name, salaire_brut) values ('Bruno', 'B', 2100);
insert into shifts (employee_id, day, start_time, end_time) select id, current_date, '18:00', '23:00' from employees where first_name = 'Bruno';
insert into requests (employee_id, type, date_from, date_to) select id, 'conges', current_date + 10, current_date + 12 from employees where first_name = 'Bruno';
reset role;
-- Données de B posées directement (comme si elles venaient de l'appli) dans d'autres tables
insert into pointages (owner_id, employee_id, day, start_at) select owner_id, id, current_date, now() - interval '3 hours' from employees where first_name = 'Bruno';
insert into salaires (owner_id, employee_id, salaire_brut, taux_horaire) select owner_id, id, 2100, 13.85 from employees where first_name = 'Bruno' on conflict do nothing;
insert into employeur (owner_id, raison_sociale) values ('bbbbbbbb-0000-0000-0000-000000000002', 'SAS B') on conflict do nothing;

-- ------------------------------------------------------------------ Étanchéité : A ne voit et ne touche rien de B
set role authenticated;
select set_config('test.uid', 'aaaaaaaa-0000-0000-0000-000000000001', false);
do $$ declare t text; n bigint; fuites text[] := '{}'; begin
  for t in select c.table_name from information_schema.columns c join information_schema.tables x using (table_schema, table_name)
      where c.table_schema = 'public' and c.column_name = 'owner_id' and x.table_type = 'BASE TABLE' loop
    begin
      execute format('select count(*) from public.%I where owner_id = %L', t, 'bbbbbbbb-0000-0000-0000-000000000002') into n;
      if n > 0 then fuites := fuites || t; end if;
    exception when insufficient_privilege then null;   -- table fermée : aucune fuite possible
    end;
  end loop;
  perform pg_temp.verifier(array_length(fuites, 1) is null, 'Étanchéité : le gérant A ne lit aucune ligne de B, dans aucune table' || case when array_length(fuites, 1) is null then '' else ' (fuite : ' || array_to_string(fuites, ', ') || ')' end);
end $$;
do $$ declare n int; ok boolean; begin
  update shifts set note = 'piraté' where owner_id = 'bbbbbbbb-0000-0000-0000-000000000002'; get diagnostics n = row_count;
  perform pg_temp.verifier(n = 0, 'Étanchéité : A ne peut pas modifier le planning de B');
  delete from employees where owner_id = 'bbbbbbbb-0000-0000-0000-000000000002'; get diagnostics n = row_count;
  perform pg_temp.verifier(n = 0, 'Étanchéité : A ne peut pas supprimer l''équipe de B');
  begin insert into shifts (owner_id, employee_id, day, start_time, end_time)
    select 'bbbbbbbb-0000-0000-0000-000000000002', id, current_date, '10:00', '11:00' from employees where first_name = 'Albert'; ok := false;
  exception when others then ok := true; end;
  perform pg_temp.verifier(ok, 'Étanchéité : A ne peut rien écrire chez B');
end $$;
select pg_temp.verifier(position('Bruno' in coalesce(public.planning_equipe(current_date - 7, current_date + 7)::text, '')) = 0
  and (public.etablissement_export()->'donnees'->'employees')::text not like '%Bruno%', 'Étanchéité : planning et export de A sans aucune donnée de B');
-- Le salarié de A ne voit que son établissement, et pas les données réservées au gérant
select set_config('test.uid', 'aaaaaaaa-0000-0000-0000-0000000000a1', false);
select pg_temp.verifier(position('Bruno' in coalesce(public.planning_equipe(current_date - 7, current_date + 7)::text, '')) = 0
  and (select count(*) from etablissements) = 0, 'Étanchéité : un salarié ne voit ni l''autre établissement ni l''abonnement');
do $$ declare ok boolean; begin
  begin perform public.etablissement_export(); ok := false; exception when others then ok := true; end;
  perform pg_temp.verifier(ok, 'Export : réservé au gérant et aux administrateurs');
  begin perform public.etablissement_creer('Salarié', '2026-12-15', '2026-12-15', false); ok := false; exception when others then ok := true; end;
  perform pg_temp.verifier(ok, 'Inscription : un compte salarié ne peut pas créer d''établissement');
end $$;

-- ------------------------------------------------------------------ Fin de l'essai : blocage dans la base, pointage toujours possible
select set_config('test.uid', 'aaaaaaaa-0000-0000-0000-000000000001', false);
reset role;
update etablissements set essai_jusqu = current_date - 8 where owner_id = 'aaaaaaaa-0000-0000-0000-000000000001';
set role authenticated;
select pg_temp.verifier(not (public.mon_abonnement()->>'ok')::boolean, 'Abonnement : essai terminé depuis plus de 7 jours détecté');
do $$ declare ok boolean; begin
  begin insert into shifts (employee_id, day, start_time, end_time) select id, current_date + 1, '10:00', '15:00' from employees where first_name = 'Albert'; ok := false;
  exception when others then ok := sqlerrm like 'ABONNEMENT:%'; end;
  perform pg_temp.verifier(ok, 'Abonnement : après l''essai, le planning ne peut plus être modifié (blocage dans la base)');
  update employees set pin_tries = 1 where first_name = 'Albert';
  perform pg_temp.verifier(true, 'Abonnement : codes et pointeuse restent utilisables après l''essai');
  perform pg_temp.verifier(json_typeof(public.etablissement_export()) = 'object', 'Abonnement : l''export reste toujours possible');
end $$;
reset role;
select set_config('test.uid', '', false);
select public.editeur_activer('gerant.a@exemple.fr', current_date + 365);
set role authenticated;
select set_config('test.uid', 'aaaaaaaa-0000-0000-0000-000000000001', false);
insert into shifts (employee_id, day, start_time, end_time) select id, current_date + 1, '10:00', '15:00' from employees where first_name = 'Albert';
select pg_temp.verifier((public.mon_abonnement()->>'statut') = 'actif', 'Abonnement : activé par l''éditeur, le planning se modifie à nouveau');

-- ------------------------------------------------------------------ Résiliation, communications, preuves
select public.resiliation_demander(true);
select public.communications_choisir(true);
reset role;
select pg_temp.verifier((select resiliation_demandee_le is not null and communications from etablissements where owner_id = 'aaaaaaaa-0000-0000-0000-000000000001')
  and (select count(*) from acceptations where owner_id = 'aaaaaaaa-0000-0000-0000-000000000001' and document in ('cgu', 'dpa', 'resiliation', 'communications_oui')) = 4,
  'Résiliation et consentements datés dans l''historique des acceptations');
do $$ declare ok boolean; begin
  begin update acceptations set version = 'x'; ok := false; exception when others then ok := true; end;
  perform pg_temp.verifier(ok, 'Preuves : l''historique des acceptations ne peut pas être modifié');
end $$;
select pg_temp.verifier(not has_function_privilege('authenticated', 'public.editeur_activer(text, date)', 'execute')
  and not has_function_privilege('authenticated', 'public.editeur_clients()', 'execute'), 'Éditeur : activation et liste des clients réservées au SQL Editor');
select pg_temp.verifier((select count(*) from public.editeur_clients()) = 2, 'Éditeur : la liste des clients montre les 2 établissements');
