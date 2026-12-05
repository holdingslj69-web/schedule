-- Schedule v16 : chacun ne voit que ce qui le concerne et ne modifie que ce qu'il a le droit de modifier.
-- Ré-exécutable sans risque. À coller dans Supabase > SQL Editor > Run, après v15.
--
-- Qui voit / modifie quoi :
--   Salarié        : son planning + le planning publié de l'équipe (prénom, initiale, horaires, « absent » sans motif),
--                    ses demandes, ses justificatifs, ses pointages, son solde de CP, ses fiches de paie, son code pointeuse.
--                    Il ne lit jamais directement les tables : uniquement par les fonctions « mes_… ».
--                    Le pointage se fait uniquement sur la tablette de l'établissement.
--   Manager        : planning, pointages, demandes, compteurs et alertes de l'équipe, sauf les siens (pointages et demandes).
--                    Pas de salaires, registre, fiches de paie, réglages, comptes.
--   Administrateur : tout, sauf ses propres pointages et demandes, son propre salaire et son propre niveau d'accès.
--   Gérant propriétaire : tout.

-- ------------------------------------------------------------ 1. Plus de pointage depuis le téléphone
-- L'ancienne fonction « pointer » permettait encore de pointer depuis l'espace salarié (hors appli).
drop function if exists public.pointer(text);

-- ------------------------------------------------------------ 2. Ancien lien de planning sans compte : supprimé
-- Toute personne ayant un ancien lien pouvait voir le planning de l'équipe sans se connecter.
drop function if exists public.planning_salarie(uuid, date, date);

-- ------------------------------------------------------------ 3. Fonctions internes : plus appelables depuis l'appli
-- Supabase donne par défaut le droit d'exécution aux comptes connectés : on le retire aux fonctions internes.
--   mon_employe      renvoyait la fiche complète (dont les empreintes des codes)
--   cp_compteur      permettait de lire le solde de CP d'un collègue
--   activation_verifier, pointeuse_par_jeton : réservées au serveur
revoke all on function public.mon_employe() from public, anon, authenticated;
revoke all on function public.cp_compteur(uuid) from public, anon, authenticated;
revoke all on function public.activation_verifier(text, text) from public, anon, authenticated;
revoke all on function public.pointeuse_par_jeton(text) from public, anon, authenticated;
revoke all on function public.alerte_code_bloque(), public.alerte_pointages(), public.alerte_requests(),
  public.registre_historiser() from public, anon, authenticated;
grant execute on function public.cp_compteur(uuid), public.activation_verifier(text, text) to service_role;

-- Les nouvelles fonctions ne sont plus ouvertes à tous par défaut : chaque fonction donne ses droits elle-même
alter default privileges in schema public revoke execute on functions from public, anon, authenticated;

-- ------------------------------------------------------------ 4. Fiche du personnel
-- Le salarié ne lit jamais la table directement ; un administrateur salarié ne change pas son propre niveau ni ne se désactive.
create or replace function public.employees_garde() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if public.mon_niveau() = 'proprietaire' or auth.uid() is null then return new; end if;
  if old.user_id = auth.uid() and (new.access_level is distinct from old.access_level or new.active is distinct from old.active
      or new.user_id is distinct from old.user_id) then
    raise exception 'Tu ne peux pas modifier ton propre niveau d''accès : demande au gérant.';
  end if;
  return new;
end $$;
revoke all on function public.employees_garde() from public, anon, authenticated;
drop trigger if exists employees_garde on public.employees;
create trigger employees_garde before update on public.employees for each row execute function public.employees_garde();

-- ------------------------------------------------------------ 5. Salaires : un administrateur salarié ne modifie pas le sien
drop policy if exists "salaires_admin" on public.salaires;
drop policy if exists "salaires_lecture" on public.salaires;
drop policy if exists "salaires_ecriture" on public.salaires;
create policy "salaires_lecture" on public.salaires for select to authenticated
  using (owner_id = public.mon_etablissement() and public.est_admin());
create policy "salaires_ecriture" on public.salaires for all to authenticated
  using (owner_id = public.mon_etablissement() and public.est_admin() and employee_id is distinct from public.mon_employe_id())
  with check (owner_id = public.mon_etablissement() and public.est_admin() and employee_id is distinct from public.mon_employe_id()
    and exists (select 1 from public.employees e where e.id = employee_id and e.owner_id = public.mon_etablissement()));

-- ------------------------------------------------------------ 6. Justificatifs : le salarié ne supprime le sien que tant que la demande est en attente
create or replace function public.peut_supprimer_justificatif(p_nom text) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare rid uuid;
begin
  begin rid := split_part(p_nom, '/', 1)::uuid; exception when others then return false; end;
  return exists (select 1 from requests r where r.id = rid
    and ((r.owner_id = public.mon_etablissement() and public.peut_gerer() and r.employee_id is distinct from public.mon_employe_id())
      or (r.employee_id = public.mon_employe_id() and r.status = 'attente')));
end $$;
revoke all on function public.peut_supprimer_justificatif(text) from public, anon;
grant execute on function public.peut_supprimer_justificatif(text) to authenticated;
drop policy if exists "justificatifs_suppression" on storage.objects;
create policy "justificatifs_suppression" on storage.objects for delete to authenticated
  using (bucket_id = 'justificatifs' and public.peut_supprimer_justificatif(name));

-- ------------------------------------------------------------ 7. Contrôle : aucune table lisible sans compte
do $$
declare t text;
begin
  for t in select tablename from pg_tables where schemaname = 'public' loop
    execute format('revoke all on public.%I from anon', t);
    execute format('alter table public.%I enable row level security', t);
  end loop;
end $$;
