-- Schedule v19 : périodes d'essai (alertes 1 semaine avant la fin) et contrats / courriers pré-remplis.
-- Administrateurs uniquement (mêmes règles que le registre du personnel, v12). Ré-exécutable sans risque.
--
-- Rappels légaux utilisés par les alertes :
--  · fin de l'essai = date prévue au registre (ou date du renouvellement signé) ;
--  · délai de prévenance de l'employeur (C. trav. L1221-25) : 24 h si moins de 8 jours de présence,
--    48 h de 8 jours à 1 mois, 2 semaines après 1 mois, 1 mois après 3 mois ; il ne prolonge jamais l'essai ;
--  · le renouvellement doit être accepté par écrit par le salarié AVANT la fin de l'essai initial.

-- ------------------------------------------------------------ Registre : informations du contrat
alter table public.registre add column if not exists adresse text not null default '';
alter table public.registre add column if not exists essai_fin date;                       -- fin de l'essai initial
alter table public.registre add column if not exists essai_renouvelable boolean not null default false;  -- clause prévue au contrat
alter table public.registre add column if not exists essai_renouvele_jusqu date;           -- renouvellement signé
alter table public.registre add column if not exists essai_issue text not null default '';
alter table public.registre add column if not exists essai_issue_date date;
alter table public.registre add column if not exists motif_cdd text not null default '';
alter table public.registre add column if not exists remplace text not null default '';
alter table public.registre add column if not exists repartition_horaires text not null default '';

alter table public.registre drop constraint if exists registre_v19_longueurs;
alter table public.registre add constraint registre_v19_longueurs check (
  char_length(adresse) <= 200 and char_length(motif_cdd) <= 300 and char_length(remplace) <= 160
  and char_length(repartition_horaires) <= 500);
alter table public.registre drop constraint if exists registre_v19_essai;
alter table public.registre add constraint registre_v19_essai check (
  essai_issue in ('', 'concluante', 'rompue')
  and (essai_fin is null or essai_fin >= date_entree)
  and (essai_renouvele_jusqu is null or (essai_fin is not null and essai_renouvele_jusqu > essai_fin)));

-- ------------------------------------------------------------ Employeur : informations des contrats
alter table public.employeur add column if not exists representant text not null default '';
alter table public.employeur add column if not exists representant_qualite text not null default '';
alter table public.employeur add column if not exists ville text not null default '';
alter table public.employeur add column if not exists urssaf text not null default '';
alter table public.employeur add column if not exists retraite_complementaire text not null default '';
alter table public.employeur add column if not exists prevoyance text not null default '';
alter table public.employeur add column if not exists mutuelle text not null default '';
alter table public.employeur drop constraint if exists employeur_v19_longueurs;
alter table public.employeur add constraint employeur_v19_longueurs check (
  char_length(representant) <= 120 and char_length(representant_qualite) <= 60 and char_length(ville) <= 80
  and char_length(urssaf) <= 120 and char_length(retraite_complementaire) <= 200
  and char_length(prevoyance) <= 200 and char_length(mutuelle) <= 200);

-- ------------------------------------------------------------ Alerte réservée aux administrateurs
create or replace function public.alerte_admin_seul(p_type text) returns boolean language sql immutable as $$
  select p_type in ('titre_sejour', 'fin_contrat', 'periode_essai');
$$;

-- Délai de prévenance de l'employeur (L1221-25) selon la présence du salarié au jour où il est prévenu
create or replace function public.essai_prevenance(p_entree date, p_jour date) returns interval
language sql immutable as $$
  select case
    when p_jour < p_entree + 8 then interval '1 day'
    when p_jour <= (p_entree + interval '1 month')::date then interval '2 days'
    when p_jour <= (p_entree + interval '3 months')::date then interval '14 days'
    else interval '1 month' end;
$$;
-- Dernier jour pour prévenir (le plus tard possible) le salarié en respectant tout le délai (le contrat s'arrête au plus tard à la fin de l'essai)
create or replace function public.essai_dernier_jour(p_entree date, p_fin date) returns date
language plpgsql immutable as $$
declare d date;
begin
  foreach d in array array[p_fin - 1, p_fin - 2, p_fin - 14, (p_fin - interval '1 month')::date] loop
    if (d + essai_prevenance(p_entree, d))::date <= p_fin then return greatest(d, p_entree); end if;
  end loop;
  return p_entree;
end $$;

-- ------------------------------------------------------------ Vérification (toutes les heures, à partir de 9 h)
-- Une seule alerte par étape grâce à la clé : 1 semaine avant la fin de l'essai, et, quand le délai de prévenance
-- est d'au moins 2 semaines, 1 semaine avant le dernier jour pour prévenir.
create or replace function public.essais_verifier() returns void
language plpgsql security definer set search_path = public as $$
declare r record; n int := 0; auj date := (now() at time zone 'Europe/Paris')::date;
  fin date; limite date; qui text; corps text; renouv boolean;
begin
  if extract(hour from now() at time zone 'Europe/Paris') < 9 then return; end if;
  for r in
    select g.* from registre g
    where g.categorie = 'salarie' and g.date_sortie is null and g.essai_issue = '' and g.essai_fin is not null
      and coalesce(g.essai_renouvele_jusqu, g.essai_fin) between auj and auj + 45
  loop
    fin := coalesce(r.essai_renouvele_jusqu, r.essai_fin);
    limite := essai_dernier_jour(r.date_entree, fin);
    qui := split_part(r.prenoms, ' ', 1) || ' ' || upper(r.nom);
    renouv := r.type_contrat = 'CDI' and r.essai_renouvelable and r.essai_renouvele_jusqu is null;
    -- a) 1 semaine avant la fin de l'essai
    if fin <= auj + 7 then
      corps := 'Essai jusqu''au ' || jour_fr(fin) || ' inclus. '
        || case when renouv then 'À faire signer avant cette date : la lettre de renouvellement (accord écrit du salarié) ou la lettre de fin d''essai. '
                when limite >= auj then 'Pour y mettre fin, lettre à remettre au plus tard le ' || jour_fr(limite) || ' inclus. '
                else 'Pour y mettre fin, lettre à remettre au plus vite (le reste du délai de prévenance sera payé). ' end
        || 'Sans rien, l''embauche est confirmée. Courriers prêts dans Registre › Contrats.';
      n := n + alerte_creer(r.owner_id, 'periode_essai', r.employee_id, 'Période d''essai : ' || qui, corps,
        'registre', 'periode_essai:' || r.id || ':' || fin || ':fin');
    end if;
    -- b) délai de prévenance long : rappel 1 semaine avant le dernier jour pour prévenir
    if fin - limite >= 14 and limite between auj and auj + 7 then
      corps := 'Essai jusqu''au ' || jour_fr(fin) || ' inclus. Pour y mettre fin en respectant le délai de prévenance ('
        || case when fin - limite >= 28 then '1 mois' else '2 semaines' end || '), prévenir au plus tard le ' || jour_fr(limite) || ' inclus.'
        || case when renouv then ' Renouvellement possible : accord écrit du salarié avant la fin.' else '' end;
      n := n + alerte_creer(r.owner_id, 'periode_essai', r.employee_id, 'Période d''essai : ' || qui || ' (à anticiper)', corps,
        'registre', 'periode_essai:' || r.id || ':' || fin || ':prevenance');
    end if;
  end loop;
  if n > 0 then perform alertes_pousser(); end if;
end $$;

revoke all on function public.essais_verifier() from public, anon, authenticated;
grant execute on function public.essais_verifier() to service_role;
grant execute on function public.essai_prevenance(date, date), public.essai_dernier_jour(date, date) to authenticated, service_role;

-- Tâche planifiée (remplacée si elle existe déjà)
select cron.schedule('schedule-essais', '7 * * * *', 'select public.essais_verifier()');
