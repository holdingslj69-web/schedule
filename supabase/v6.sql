-- Schedule v6 : compteurs (CP, heures sup, repas, fériés…), types d'absence légaux,
-- absences justifiées / injustifiées, justificatifs. Ré-exécutable sans risque.

-- ------------------------------------------------------------ Salariés
alter table public.employees add column if not exists date_entree date;
alter table public.employees add column if not exists cp_reference date;
update public.employees set date_entree = coalesce(date_entree, created_at::date), cp_reference = coalesce(cp_reference, current_date);
alter table public.employees alter column cp_reference set default current_date;
comment on column public.employees.conges_solde is 'Solde de congés payés à la date cp_reference (saisi par le gérant)';

-- ------------------------------------------------------------ Réglages
alter table public.reglages add column if not exists valeur_repas numeric(5,2) not null default 4.25;

-- ------------------------------------------------------------ Absences
alter table public.requests drop constraint if exists requests_type_check;
alter table public.requests add constraint requests_type_check check (type in (
  'conges', 'sans_solde', 'repos', 'soiree', 'indispo', 'recuperation', 'maladie', 'at', 'maternite', 'paternite',
  'naissance', 'naissance_supp', 'parental', 'familial', 'enfant_malade', 'formation', 'injustifiee', 'autre'));
alter table public.requests drop constraint if exists requests_check;
alter table public.requests drop constraint if exists requests_periode;
alter table public.requests add constraint requests_periode check (date_to >= date_from and date_to - date_from <= 400);
alter table public.requests add column if not exists sous_type text not null default '';
alter table public.requests add column if not exists justifiee boolean;
alter table public.requests add column if not exists justificatif text;
alter table public.requests add column if not exists vu boolean not null default false;
update public.requests set vu = true where status <> 'attente';

-- Types qui sont des droits (déclarés par le salarié, pas soumis à accord)
create or replace function public.type_de_droit(p_type text) returns boolean language sql immutable as $$
  select p_type in ('maladie', 'at', 'maternite', 'paternite', 'naissance', 'naissance_supp', 'familial', 'enfant_malade');
$$;

-- ------------------------------------------------------------ Compteur de congés payés
-- Solde = solde saisi à la date de référence + 2,5 j ouvrables par mois écoulé
-- (2 j pour un mois entier d'arrêt maladie non professionnel) − jours de CP accordés depuis.
create or replace function public.cp_compteur(p_employee uuid) returns json
language sql stable security definer set search_path = public as $$
  with e as (select * from employees where id = p_employee),
  mois as (
    select (g - interval '1 month')::date as debut, (g - interval '1 day')::date as fin
    from e, generate_series(date_trunc('month', e.cp_reference) + interval '1 month', date_trunc('month', current_date), interval '1 month') g
  ),
  acquis as (
    select coalesce(sum(case when exists (
      select 1 from requests r where r.employee_id = p_employee and r.type = 'maladie' and r.status = 'acceptee'
        and r.date_from <= mois.debut and r.date_to >= mois.fin) then 2.0 else 2.5 end), 0) as j
    from mois
  ),
  pris as (
    select coalesce(sum(r.jours_decomptes), 0) as j from requests r, e
    where r.employee_id = p_employee and r.type = 'conges' and r.status = 'acceptee' and r.date_from >= e.cp_reference
  )
  select json_build_object('initial', e.conges_solde, 'reference', e.cp_reference, 'acquis', acquis.j, 'pris', pris.j,
    'solde', e.conges_solde + acquis.j - pris.j)
  from e, acquis, pris;
$$;

create or replace function public.compteurs_cp() returns json
language sql stable security definer set search_path = public as $$
  select coalesce(json_object_agg(id, cp_compteur(id)), '{}'::json) from employees
  where owner_id = auth.uid() and not est_salarie();
$$;

-- ------------------------------------------------------------ Profil salarié (avec compteur CP)
create or replace function public.mon_profil() returns json
language plpgsql stable security definer set search_path = public as $$
declare e employees;
begin
  if auth.uid() is null then return null; end if;
  select * into e from employees where user_id = auth.uid() limit 1;
  if e.id is null then return json_build_object('role', 'gerant'); end if;
  if not e.active then return json_build_object('role', 'inactif'); end if;
  return json_build_object('role', 'salarie', 'employe', json_build_object(
    'id', e.id, 'prenom', e.first_name, 'nom', e.last_name, 'poste', e.role, 'contrat', e.contract,
    'heures', e.weekly_hours, 'mineur', e.is_minor, 'couleur', e.color, 'login', e.login,
    'code_pointeuse', e.pin_hash is not null, 'cp', cp_compteur(e.id), 'conges_solde', (cp_compteur(e.id) ->> 'solde')::numeric));
end $$;

-- ------------------------------------------------------------ Demandes du salarié
create or replace function public.mes_demandes() returns json
language sql stable security definer set search_path = public as $$
  select coalesce(json_agg(json_build_object('id', r.id, 'type', r.type, 'sous_type', r.sous_type, 'date_from', r.date_from,
    'date_to', r.date_to, 'motif', r.motif, 'status', r.status, 'reponse', r.reponse, 'justificatif', r.justificatif,
    'justifiee', r.justifiee, 'created_at', r.created_at, 'decided_at', r.decided_at) order by r.date_from desc), '[]'::json)
  from requests r where r.employee_id = (mon_employe()).id and r.date_to >= current_date - 365;
$$;

drop function if exists public.creer_demande(text, date, date, text);
create or replace function public.creer_demande(p_type text, p_from date, p_to date, p_motif text, p_sous_type text default '')
returns json language plpgsql security definer set search_path = public as $$
declare e employees; r requests; jour date := (now() at time zone 'Europe/Paris')::date; droit boolean := type_de_droit(p_type);
begin
  e := mon_employe();
  if e.id is null then raise exception 'Compte salarié introuvable.'; end if;
  if p_type = 'injustifiee' then raise exception 'Type de demande non autorisé.'; end if;
  -- Arrêts et événements familiaux peuvent être déclarés après coup (60 jours au plus)
  if p_from < jour - (case when p_type in ('maladie', 'at', 'familial', 'enfant_malade') then 60 else 0 end) then
    raise exception 'La date de début est trop ancienne.';
  end if;
  if (select count(*) from requests where employee_id = e.id and status = 'attente') >= 10 then
    raise exception 'Tu as déjà 10 demandes en attente.';
  end if;
  insert into requests (owner_id, employee_id, type, sous_type, date_from, date_to, motif, status, decided_at)
  values (e.owner_id, e.id, p_type, left(coalesce(p_sous_type, ''), 60), p_from, coalesce(p_to, p_from), left(coalesce(p_motif, ''), 300),
    case when droit then 'acceptee' else 'attente' end, case when droit then now() end)
  returning * into r;
  return json_build_object('id', r.id, 'status', r.status);
end $$;

create or replace function public.joindre_justificatif(p_id uuid, p_chemin text) returns void
language sql security definer set search_path = public as $$
  update requests set justificatif = p_chemin
  where id = p_id and employee_id = (mon_employe()).id and p_chemin like p_id::text || '/%';
$$;

-- ------------------------------------------------------------ Stockage privé des justificatifs
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('justificatifs', 'justificatifs', false, 5242880, array['application/pdf', 'image/jpeg', 'image/png', 'image/webp', 'image/heic'])
on conflict (id) do update set public = false, file_size_limit = 5242880;

-- Accès : le gérant de l'établissement et le salarié concerné uniquement (chemin = id_demande/fichier)
create or replace function public.acces_justificatif(p_nom text) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare rid uuid;
begin
  begin rid := split_part(p_nom, '/', 1)::uuid; exception when others then return false; end;
  return exists (select 1 from requests r where r.id = rid
    and ((r.owner_id = auth.uid() and not est_salarie()) or r.employee_id = (mon_employe()).id));
end $$;

drop policy if exists "justificatifs_lecture" on storage.objects;
create policy "justificatifs_lecture" on storage.objects for select to authenticated
  using (bucket_id = 'justificatifs' and public.acces_justificatif(name));
drop policy if exists "justificatifs_depot" on storage.objects;
create policy "justificatifs_depot" on storage.objects for insert to authenticated
  with check (bucket_id = 'justificatifs' and public.acces_justificatif(name));
drop policy if exists "justificatifs_suppression" on storage.objects;
create policy "justificatifs_suppression" on storage.objects for delete to authenticated
  using (bucket_id = 'justificatifs' and public.acces_justificatif(name));

-- ------------------------------------------------------------ Droits
revoke all on function public.cp_compteur(uuid), public.compteurs_cp(), public.joindre_justificatif(uuid, text),
  public.creer_demande(text, date, date, text, text), public.acces_justificatif(text) from public, anon;
grant execute on function public.compteurs_cp(), public.joindre_justificatif(uuid, text),
  public.creer_demande(text, date, date, text, text), public.acces_justificatif(text), public.type_de_droit(text) to authenticated;
grant execute on function public.cp_compteur(uuid) to service_role;
grant select, insert, update, delete on all tables in schema public to service_role;
