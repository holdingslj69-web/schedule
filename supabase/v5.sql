-- Schedule v5 : pointage uniquement sur la tablette de l'établissement (pointeuse), avec code personnel.
-- Ré-exécutable sans risque.

-- Code pointeuse personnel (4 chiffres, stocké chiffré) et anti-essais
alter table public.employees add column if not exists pin_hash text;
alter table public.employees add column if not exists pin_tries int not null default 0;
alter table public.employees add column if not exists pin_bloque_jusqu timestamptz;
alter table public.employees add column if not exists pin_defini boolean generated always as (pin_hash is not null) stored;

-- Appareils autorisés à servir de pointeuse
create table if not exists public.pointeuses (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  nom text not null default 'Tablette' check (char_length(nom) <= 40),
  token_hash text not null unique,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  derniere_utilisation timestamptz
);
grant select, update, delete on public.pointeuses to authenticated;
grant select, insert, update, delete on public.pointeuses to service_role;
revoke all on public.pointeuses from anon;
alter table public.pointeuses enable row level security;
drop policy if exists "pointeuses_proprietaire" on public.pointeuses;
create policy "pointeuses_proprietaire" on public.pointeuses for all to authenticated
  using (owner_id = auth.uid() and not public.est_salarie())
  with check (owner_id = auth.uid() and not public.est_salarie());

-- Le pointage depuis le téléphone du salarié est supprimé
drop function if exists public.pointer(text);

-- Gérant : autorise l'appareil courant comme pointeuse (renvoie le jeton à garder sur la tablette)
create or replace function public.creer_pointeuse(p_nom text) returns text
language plpgsql security definer set search_path = public, extensions as $$
declare jeton text := encode(gen_random_bytes(24), 'hex');
begin
  if auth.uid() is null or public.est_salarie() then raise exception 'Accès refusé.'; end if;
  insert into pointeuses (owner_id, nom, token_hash)
  values (auth.uid(), left(coalesce(nullif(trim(p_nom), ''), 'Tablette'), 40), encode(digest(jeton, 'sha256'), 'hex'));
  return jeton;
end $$;

create or replace function public.pointeuse_par_jeton(p_token text) returns public.pointeuses
language sql stable security definer set search_path = public, extensions as $$
  select * from pointeuses where token_hash = encode(digest(coalesce(p_token, ''), 'sha256'), 'hex') and active limit 1;
$$;

-- Tablette : liste de l'équipe, qui est en service, horaires prévus du jour
create or replace function public.pointeuse_equipe(p_token text) returns json
language plpgsql stable security definer set search_path = public, extensions as $$
declare p pointeuses; jour date := (now() at time zone 'Europe/Paris')::date;
begin
  p := pointeuse_par_jeton(p_token);
  if p.id is null then return null; end if;
  return json_build_object('nom', p.nom, 'employes', (
    select coalesce(json_agg(json_build_object(
      'id', e.id, 'prenom', e.first_name, 'initiale', left(e.last_name, 1), 'couleur', e.color, 'poste', e.role,
      'code_defini', e.pin_hash is not null,
      'en_cours', (select min(start_at) from pointages pt where pt.employee_id = e.id and pt.end_at is null and pt.start_at > now() - interval '16 hours'),
      'prevu', (select coalesce(json_agg(json_build_object('start', s.start_time, 'end', s.end_time) order by s.start_time), '[]'::json)
                from shifts s where s.employee_id = e.id and s.day = jour)
    ) order by e.first_name), '[]'::json)
    from employees e where e.owner_id = p.owner_id and e.active));
end $$;

-- Tablette : pointer arrivée ou départ avec le code personnel
create or replace function public.pointeuse_pointer(p_token text, p_employee uuid, p_pin text) returns json
language plpgsql security definer set search_path = public, extensions as $$
declare p pointeuses; e employees; ouvert pointages; jour date := (now() at time zone 'Europe/Paris')::date;
begin
  p := pointeuse_par_jeton(p_token);
  if p.id is null then return json_build_object('ok', false, 'message', 'Cette tablette n''est plus autorisée.'); end if;
  select * into e from employees where id = p_employee and owner_id = p.owner_id and active;
  if e.id is null then return json_build_object('ok', false, 'message', 'Salarié introuvable.'); end if;
  if e.pin_hash is null then return json_build_object('ok', false, 'message', 'Crée d''abord ton code pointeuse dans ton espace Schedule (onglet Compte).'); end if;
  if e.pin_bloque_jusqu is not null and e.pin_bloque_jusqu > now() then
    return json_build_object('ok', false, 'message', 'Trop d''erreurs : réessaie dans quelques minutes ou préviens ton responsable.');
  end if;
  if crypt(coalesce(p_pin, ''), e.pin_hash) <> e.pin_hash then
    update employees set
      pin_bloque_jusqu = case when pin_tries + 1 >= 5 then now() + interval '15 minutes' else null end,
      pin_tries = case when pin_tries + 1 >= 5 then 0 else pin_tries + 1 end
    where id = e.id;
    return json_build_object('ok', false, 'message', 'Code incorrect.');
  end if;
  update employees set pin_tries = 0, pin_bloque_jusqu = null where id = e.id;
  update pointeuses set derniere_utilisation = now() where id = p.id;
  select * into ouvert from pointages where employee_id = e.id and end_at is null
    and start_at > now() - interval '16 hours' order by start_at desc limit 1;
  if ouvert.id is null then
    insert into pointages (owner_id, employee_id, day, start_at) values (e.owner_id, e.id, jour, now());
    return json_build_object('ok', true, 'action', 'arrivee', 'prenom', e.first_name, 'heure', now());
  else
    update pointages set end_at = now() where id = ouvert.id;
    return json_build_object('ok', true, 'action', 'depart', 'prenom', e.first_name, 'heure', now(),
      'duree_min', round(extract(epoch from (now() - ouvert.start_at)) / 60));
  end if;
end $$;

-- Salarié : choisir ou changer son code pointeuse (4 chiffres)
create or replace function public.definir_code_pointeuse(p_pin text) returns void
language plpgsql security definer set search_path = public, extensions as $$
declare e employees;
begin
  e := mon_employe();
  if e.id is null then raise exception 'Compte salarié introuvable.'; end if;
  if p_pin !~ '^[0-9]{4}$' then raise exception 'Le code doit faire exactement 4 chiffres.'; end if;
  if p_pin in ('0000', '1111', '2222', '3333', '4444', '5555', '6666', '7777', '8888', '9999', '1234', '4321') then
    raise exception 'Code trop simple : choisis-en un autre.';
  end if;
  update employees set pin_hash = crypt(p_pin, gen_salt('bf')), pin_tries = 0, pin_bloque_jusqu = null where id = e.id;
end $$;

-- Gérant : effacer le code d'un salarié (code oublié)
create or replace function public.effacer_code_pointeuse(p_employee uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if public.est_salarie() or not exists (select 1 from employees where id = p_employee and owner_id = auth.uid()) then
    raise exception 'Accès refusé.';
  end if;
  update employees set pin_hash = null, pin_tries = 0, pin_bloque_jusqu = null where id = p_employee;
end $$;

-- Le profil du salarié indique s'il a un code pointeuse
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
    'heures', e.weekly_hours, 'mineur', e.is_minor, 'couleur', e.color, 'conges_solde', e.conges_solde, 'login', e.login,
    'code_pointeuse', e.pin_hash is not null));
end $$;

revoke all on function public.creer_pointeuse(text), public.pointeuse_par_jeton(text), public.pointeuse_equipe(text),
  public.pointeuse_pointer(text, uuid, text), public.definir_code_pointeuse(text), public.effacer_code_pointeuse(uuid) from public, anon;
grant execute on function public.creer_pointeuse(text), public.definir_code_pointeuse(text), public.effacer_code_pointeuse(uuid) to authenticated;
grant execute on function public.pointeuse_equipe(text), public.pointeuse_pointer(text, uuid, text) to anon, authenticated;
