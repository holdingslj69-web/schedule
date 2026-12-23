-- =====================================================================
-- Schedule v26 : objectif de l'année — à exécuter après v25.sql, ré-exécutable
--  - Yannis donne les ventes à faire dans l'année : la base les répartit par trimestre et par mois (saisonnalité), puis par jour ;
--  - à chaque journée saisie, ce qui reste à faire dans le trimestre est réparti sur les jours suivants (primes_caps) ;
--  - à la fin d'un trimestre, le manque ou l'avance est réparti sur les trimestres suivants, jamais sous le point mort ;
--  - un trimestre commencé, montré à l'équipe ou clôturé ne change plus tout seul : ses règles ont été remises aux salariés.
-- L'objectif du jour ajusté est un repère. La cagnotte se calcule toujours sur l'objectif fixe du trimestre (v25).
-- =====================================================================

create table if not exists public.primes_annees (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default public.mon_etablissement() references auth.users(id) on delete cascade,
  debut date not null check (extract(day from debut) = 1),
  objectif numeric not null check (objectif > 0),                       -- ventes HT de l'année
  point_mort numeric not null default 0 check (point_mort >= 0),        -- ventes HT de l'année qui couvrent toutes les charges
  tva numeric not null default 11.7 check (tva between 0 and 20),       -- TVA moyenne, pour saisir l'objectif TTC
  saison numeric[] not null check (array_length(saison, 1) = 12 and 0 <= all (saison)),  -- force de chaque mois, janvier … décembre
  poids numeric[] not null default '{100,100,100,100,100,56,56}' check (array_length(poids, 1) = 7 and 0 <= all (poids)),
  created_at timestamptz not null default now(),
  unique (owner_id, debut),
  check (objectif >= point_mort)
);
alter table public.primes_annees enable row level security;
revoke all on public.primes_annees from anon, authenticated;
grant select, insert, update, delete on public.primes_annees to authenticated, service_role;
drop policy if exists "primes_admin" on public.primes_annees;
create policy "primes_admin" on public.primes_annees for all to authenticated
  using (owner_id = public.mon_etablissement() and public.est_admin())
  with check (owner_id = public.mon_etablissement() and public.est_admin());

-- Objectif ajusté des jours à venir : ce qui reste à faire dans le trimestre, réparti selon la force des jours.
-- Un jour passé pas encore saisi est compté comme réussi, pour ne pas gonfler les jours suivants à tort.
create or replace function public.primes_caps(p_id uuid) returns table (jour date, cap numeric)
language sql stable security definer set search_path = public as $$
  with b as (select b.*, b.jour >= (now() at time zone 'Europe/Paris')::date and b.ventes is null and b.ouvert as avenir from primes_base(p_id) b),
  s as (select greatest(0, sum(objectif) - coalesce(sum(ventes), 0) - coalesce(sum(objectif) filter (where ventes is null and not avenir), 0)) as reste,
    sum(objectif) filter (where avenir) as poids from b)
  select b.jour, round(case when b.avenir then s.reste * b.objectif / nullif(s.poids, 0) else b.objectif end, 2) from b cross join s;
$$;

-- Les 12 mois : prévu au départ, ajusté, réalisé. p_debut : on recalcule aussi le trimestre en cours s'il n'est pas montré à l'équipe.
create or replace function public.primes_annee_mois(p_id uuid, p_debut boolean default false)
returns table (n int, mois date, trimestre date, depart numeric, ajuste numeric, realise numeric, fige boolean, trimestre_id uuid)
language sql stable security definer set search_path = public as $$
  with a as (select * from primes_annees where id = p_id),
  auj as (select (now() at time zone 'Europe/Paris')::date as j),
  m as (
    select g.n, (a.debut + make_interval(months => g.n - 1))::date as mois, (a.debut + make_interval(months => (g.n - 1) / 3 * 3))::date as trimestre, (g.n - 1) % 3 + 1 as rang,
      a.saison[extract(month from a.debut + make_interval(months => g.n - 1))::int] as force
    from a, generate_series(1, 12) g(n)
  ),
  t as (
    select t.id, t.debut, t.objectifs, t.publie or t.cloture_le is not null or (t.debut <= auj.j and not p_debut) as fige,
      -- trimestre en cours : on compte qu'il atteindra son objectif ; terminé : ce qui a été vendu
      case when auj.j > (t.debut + interval '3 months')::date - 1 and v.tot is not null then v.tot else greatest(coalesce(v.tot, 0), (select sum(o) from unnest(t.objectifs) o)) end as compte
    from a join primes_trimestres t on t.owner_id = a.owner_id and t.debut in (select trimestre from m) cross join auj
      left join lateral (select sum(j.ventes) as tot from primes_jours j where j.trimestre_id = t.id) v on true
  ),
  f as (select sum(m.force) as tout, sum(m.force) filter (where not coalesce(t.fige, false)) as libre from m left join t on t.debut = m.trimestre),
  r as (select a.objectif - coalesce((select sum(t.compte) from t where t.fige), 0) as reste from a)
  select m.n, m.mois, m.trimestre, round(a.objectif * m.force / nullif(f.tout, 0), 0),
    case when coalesce(t.fige, false) then t.objectifs[m.rang]
      else round(greatest(r.reste * m.force / nullif(f.libre, 0), a.point_mort * m.force / nullif(f.tout, 0)), 0) end,
    (select sum(j.ventes) from primes_jours j where j.trimestre_id = t.id and date_trunc('month', j.jour)::date = m.mois),
    coalesce(t.fige, false), t.id
  from m cross join a cross join f cross join r left join t on t.debut = m.trimestre order by m.n;
$$;

create or replace function public.primes_annee(p_id uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.est_admin() or not exists (select 1 from primes_annees where id = p_id and owner_id = public.mon_etablissement()) then
    raise exception 'Réservé au gérant et aux administrateurs.'; end if;
  return (select jsonb_agg(to_jsonb(m) order by m.n) from primes_annee_mois(p_id) m);
end $$;

-- Crée les trimestres de l'année et remet à jour ceux qui peuvent encore changer. Appelée après chaque saisie.
create or replace function public.primes_annee_appliquer(p_id uuid, p_debut boolean default false) returns int
language plpgsql security definer set search_path = public as $$
declare a primes_annees; d primes_trimestres; x record; n int := 0;
begin
  select * into a from primes_annees where id = p_id and owner_id = public.mon_etablissement();
  if a.id is null or not public.est_admin() then raise exception 'Réservé au gérant et aux administrateurs.'; end if;
  if (select sum(f) from unnest(a.saison) f) <= 0 or (select sum(f) from unnest(a.poids) f) <= 0 then raise exception 'Il faut au moins un mois et un jour ouverts.'; end if;
  for x in select m.trimestre, m.trimestre_id, array_agg(m.ajuste order by m.n) as objectifs from primes_annee_mois(p_id, p_debut) m where not m.fige group by 1, 2 order by 1 loop
    if x.trimestre_id is not null then
      update primes_trimestres set objectifs = x.objectifs, poids = a.poids where id = x.trimestre_id and (objectifs, poids) is distinct from (x.objectifs, a.poids);
    else
      -- nouveau trimestre : mêmes règles que le dernier créé
      select * into d from primes_trimestres where owner_id = a.owner_id order by debut desc limit 1;
      if d.id is null then insert into primes_trimestres (owner_id, debut, objectifs, poids) values (a.owner_id, x.trimestre, x.objectifs, a.poids);
      else insert into primes_trimestres (owner_id, debut, objectifs, poids, cout_prevu, part, maximum, charge, ponctualite, tolerance, retards_acceptes, montrer_ca)
        values (a.owner_id, x.trimestre, x.objectifs, a.poids, d.cout_prevu, d.part, d.maximum, d.charge, d.ponctualite, d.tolerance, d.retards_acceptes, d.montrer_ca);
      end if;
    end if;
    n := n + 1;
  end loop;
  return n;
end $$;

-- Reprend les règles et les objectifs (équipe, cuisine, salle, employés) du trimestre d'avant
create or replace function public.primes_reprendre(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare t primes_trimestres; d primes_trimestres;
begin
  select * into t from primes_trimestres where id = p_id and owner_id = public.mon_etablissement();
  if t.id is null or not public.est_admin() then raise exception 'Réservé au gérant et aux administrateurs.'; end if;
  if t.publie then raise exception 'Ce trimestre est déjà montré à l''équipe.'; end if;
  select * into d from primes_trimestres where owner_id = t.owner_id and debut < t.debut order by debut desc limit 1;
  if d.id is null then raise exception 'Il n''y a pas de trimestre avant celui-ci.'; end if;
  if exists (select 1 from primes_defis where trimestre_id = t.id) then raise exception 'Ce trimestre a déjà ses objectifs.'; end if;
  update primes_trimestres set cout_prevu = d.cout_prevu, part = d.part, maximum = d.maximum, charge = d.charge, ponctualite = d.ponctualite,
    tolerance = d.tolerance, retards_acceptes = d.retards_acceptes, montrer_ca = d.montrer_ca where id = t.id;
  insert into primes_defis (owner_id, trimestre_id, nom, periode, quantite, montant, pour, employe_id, sens, mode, actif, created_at)
    select o.owner_id, t.id, o.nom, o.periode, o.quantite, o.montant, o.pour, o.employe_id, o.sens, o.mode, o.actif, clock_timestamp()
    from primes_defis o left join employees e on e.id = o.employe_id where o.trimestre_id = d.id and (o.employe_id is null or e.active) order by o.created_at;
end $$;

-- ------------------------------------------------------------------ Fonctions de la v25 complétées : objectif du jour ajusté
create or replace function public.primes_gerant(p_id uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare t primes_trimestres; j date := (now() at time zone 'Europe/Paris')::date; fin date;
begin
  select * into t from primes_trimestres where id = p_id and owner_id = public.mon_etablissement();
  if t.id is null or not public.est_admin() then raise exception 'Réservé au gérant et aux administrateurs.'; end if;
  fin := (t.debut + interval '3 months')::date - 1; j := least(j, fin);
  return jsonb_build_object('cagnotte', public.primes_cagnotte(p_id, j), 'regles', public.primes_regles(p_id),
    'parts', case when t.cloture_le is not null then t.resultat->'parts' else (select coalesce(jsonb_agg(to_jsonb(p)), '[]') from primes_parts(p_id, j) p) end,
    'jours', (select jsonb_agg(jsonb_build_object('jour', b.jour, 'ouvert', b.ouvert, 'objectif', round(b.objectif, 2), 'ventes', b.ventes, 'quantites', b.quantites, 'cap', c.cap) order by b.jour) from primes_base(p_id) b left join primes_caps(p_id) c on c.jour = b.jour),
    'defis', (select coalesce(jsonb_agg(to_jsonb(d)), '[]') from primes_defis_etat(p_id, j) d),
    'retards', (select coalesce(jsonb_agg(to_jsonb(r) || jsonb_build_object('nom', e.first_name) order by r.jour desc), '[]') from primes_retards(p_id, j) r join employees e on e.id = r.employee_id and e.role <> 'direction'),
    'equipe', (select coalesce(jsonb_agg(jsonb_build_object('id', q.employee_id, 'nom', q.nom, 'poste', q.poste) order by q.nom), '[]') from primes_equipe(p_id) q),
    'etp', (select coalesce(sum(f), 0) from primes_equipe(p_id)));
end $$;

create or replace function public.primes_moi() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare e employees; t primes_trimestres; j date := (now() at time zone 'Europe/Paris')::date; c jsonb; moi jsonb;
begin
  e := mon_employe();
  if e.id is null then return null; end if;
  select * into t from primes_trimestres where owner_id = e.owner_id and publie and debut <= j order by debut desc limit 1;
  if t.id is null then return null; end if;
  j := least(j, (t.debut + interval '3 months')::date - 1);
  c := primes_cagnotte(t.id, j);
  if t.cloture_le is not null then
    c := t.resultat->'cagnotte';
    select p into moi from jsonb_array_elements(t.resultat->'parts') p where (p->>'employee_id')::uuid = e.id;
  else
    select to_jsonb(p) into moi from primes_parts(t.id, j) p where p.employee_id = e.id;
  end if;
  if moi is null then return null; end if;
  return jsonb_build_object('objectif_jour', case when t.montrer_ca and t.cloture_le is null then (select k.cap from primes_caps(t.id) k where k.jour = j) end, 'jour', j, 'cloture', t.cloture_le is not null, 'moi', moi, 'regles', primes_regles(t.id, e.id),
    'cagnotte', case when t.montrer_ca then c - 'marge' - 'base' - 'ventes' else c - 'marge' - 'base' - 'ventes' - 'avance' - 'objectif_a_ce_jour' - 'objectif' end,
    'defis', (select coalesce(jsonb_agg(to_jsonb(d)), '[]') from primes_defis_etat(t.id, j) d where primes_concerne(d.pour, d.employe_id, e.role, e.id)),
    'retards', (select coalesce(jsonb_agg(jsonb_build_object('jour', r.jour, 'minutes', r.minutes, 'justifie', r.justifie) order by r.jour), '[]') from primes_retards(t.id, j) r where r.employee_id = e.id),
    'historique', (select coalesce(jsonb_agg(jsonb_build_object('jour', h.jour, 'brut', (primes_cagnotte(t.id, h.jour)->>'brut')::numeric) order by h.jour), '[]')
      from (select b.jour from primes_base(t.id) b where b.ventes is not null and b.jour <= j order by b.jour desc limit 14) h));
end $$;

create or replace function public.primes_pointeuse(p_token text, p_employee uuid) returns jsonb
language plpgsql stable security definer set search_path = public, extensions as $$
declare p pointeuses; e employees; t primes_trimestres; j date := (now() at time zone 'Europe/Paris')::date; c jsonb; d0 date; dif numeric;
begin
  p := pointeuse_par_jeton(p_token);
  if p.id is null then return null; end if;
  select * into e from employees where id = p_employee and owner_id = p.owner_id and active;
  select * into t from primes_trimestres where owner_id = p.owner_id and publie and cloture_le is null
    and j between debut and (debut + interval '3 months')::date - 1;
  if e.id is null or t.id is null or e.role = 'direction' then return null; end if;
  c := primes_cagnotte(t.id, j); d0 := (c->>'dernier')::date;
  if d0 is not null then dif := (c->>'brut')::numeric - (primes_cagnotte(t.id, d0 - 1)->>'brut')::numeric; end if;
  return jsonb_build_object('montrer_ca', t.montrer_ca, 'evolution', dif,
    'objectif_jour', case when t.montrer_ca then (select c.cap from primes_caps(t.id) c where c.jour = j) end,
    'cagnotte', case when t.montrer_ca then c - 'marge' - 'base' - 'ventes' else c - 'marge' - 'base' - 'ventes' - 'avance' - 'objectif_a_ce_jour' - 'objectif' end,
    'defis', (select coalesce(jsonb_agg(to_jsonb(d)), '[]') from primes_defis_etat(t.id, j) d where d.pour in ('tous', e.role)));
end $$;

create or replace function public.etablissement_export() returns json
language plpgsql security definer set search_path = public as $$
declare o uuid := public.mon_etablissement(); r jsonb := '{}'::jsonb; t text; n jsonb;
begin
  if o is null or not public.est_admin() then raise exception 'Réservé au gérant et aux administrateurs.'; end if;
  foreach t in array array['etablissements', 'reglages', 'employeur', 'employees', 'shifts', 'published_weeks', 'planning_jours', 'horaires_restaurant',
      'requests', 'pointages', 'releves', 'salaires', 'registre', 'registre_historique', 'bulletins', 'mutuelle', 'mutuelle_salaries', 'feries_annee', 'acceptations',
      'primes_trimestres', 'primes_defis', 'primes_jours', 'primes_justifies', 'primes_annees'] loop
    if to_regclass('public.' || t) is null then continue; end if;
    execute format('select coalesce(jsonb_agg(to_jsonb(x) - %L - %L - %L), ''[]''::jsonb) from public.%I x where x.owner_id = $1', 'pin_hash', 'token_hash', 'code_hash', t) into n using o;
    r := r || jsonb_build_object(t, n);
  end loop;
  return json_build_object('logiciel', 'Schedule', 'exporte_le', now(), 'etablissement', o, 'donnees', r,
    'note', 'Export complet des données de l''établissement (format JSON ouvert). Les codes d''accès et mots de passe ne sont jamais exportés. Les fichiers déposés (justificatifs, bulletins) sont téléchargeables depuis l''appli.');
end $$;

revoke all on function public.primes_caps(uuid), public.primes_annee_mois(uuid, boolean), public.primes_annee(uuid), public.primes_annee_appliquer(uuid, boolean), public.primes_reprendre(uuid) from public, anon, authenticated;
grant execute on function public.primes_annee(uuid), public.primes_annee_appliquer(uuid, boolean), public.primes_reprendre(uuid) to authenticated;

select 'Schedule v26 installée : objectif de l''année' as resultat;
