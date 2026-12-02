-- Schedule v10 : l'administrateur choisit les demandes que les salariés peuvent faire. Ré-exécutable sans risque.
alter table public.reglages add column if not exists types_salaries text[] not null
  default array['conges', 'repos', 'soiree', 'sans_solde', 'formation', 'autre'];

-- Types proposés au salarié : ceux choisis par l'administrateur + les absences de droit (toujours possibles)
create or replace function public.types_demande_autorises() returns text[]
language sql stable security definer set search_path = public as $$
  select coalesce((select r.types_salaries from reglages r
    where r.owner_id = (select owner_id from employees where user_id = auth.uid() and active limit 1)),
    array['conges', 'repos', 'soiree', 'sans_solde', 'formation', 'autre']);
$$;
revoke all on function public.types_demande_autorises() from public, anon;
grant execute on function public.types_demande_autorises() to authenticated;

create or replace function public.creer_demande(p_type text, p_from date, p_to date, p_motif text, p_sous_type text default '')
returns json language plpgsql security definer set search_path = public as $$
declare e employees; r requests; jour date := (now() at time zone 'Europe/Paris')::date; droit boolean := type_de_droit(p_type);
begin
  e := mon_employe();
  if e.id is null then raise exception 'Compte salarié introuvable.'; end if;
  if p_type = 'injustifiee' or (not droit and p_type <> 'parental' and not (p_type = any(types_demande_autorises()))) then
    raise exception 'Ce type de demande n''est pas ouvert : vois directement avec ton responsable.';
  end if;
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
