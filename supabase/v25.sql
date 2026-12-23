-- =====================================================================
-- Schedule v25 : cagnotte de primes au trimestre — à exécuter après v24.sql, ré-exécutable
--  - la cagnotte se remplit quand les ventes dépassent l'objectif et redescend en cas de retard, jamais sous 0 ;
--  - objectif du trimestre non dépassé = aucune prime, défis compris ;
--  - l'équipe reçoit une part de la marge gagnée AU-DESSUS de l'objectif, charges comprises (jamais plus que le maximum réglé) ;
--  - sans lien avec la caisse : les ventes du jour sont recopiées du ticket de fermeture.
-- Qui voit quoi : réglages, ventes et parts de tous = gérant et administrateurs. Salarié = la cagnotte et SA part
-- (primes_moi). Tablette = la cagnotte de l'équipe seulement, jamais une part personnelle (primes_pointeuse).
-- Le calcul est fait ici et nulle part ailleurs. Estimations à faire valider par le cabinet de paie.
-- =====================================================================

create table if not exists public.primes_trimestres (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default public.mon_etablissement() references auth.users(id) on delete cascade,
  debut date not null check (extract(day from debut) = 1),
  objectifs numeric[] not null check (array_length(objectifs, 1) = 3 and 0 <= all (objectifs)),   -- ventes HT, un par mois
  poids numeric[] not null default '{100,100,100,100,100,56,56}' check (array_length(poids, 1) = 7 and 0 <= all (poids)), -- lundi … dimanche, 0 = fermé
  cout_prevu numeric not null default 32 check (cout_prevu between 0 and 95),   -- coût des produits, % des ventes HT
  cout_reel numeric check (cout_reel between 0 and 100),                        -- constaté à l'inventaire
  part numeric not null default 50 check (part between 0 and 100),              -- part de la marge en plus pour l'équipe, %
  maximum numeric not null default 60 check (maximum between 0 and 100),        -- idem, défis compris
  charge numeric not null default 1.5 check (charge between 1 and 3),           -- coût employeur pour 1 € brut
  ponctualite numeric not null default 10 check (ponctualite between 0 and 100),
  tolerance int not null default 5 check (tolerance between 0 and 120),         -- minutes
  retards_acceptes int not null default 1 check (retards_acceptes between 0 and 31),
  montrer_ca boolean not null default true,
  publie boolean not null default false,        -- visible par l'équipe (après remise du règlement)
  cloture_le timestamptz,
  resultat jsonb,                               -- montants figés à la clôture
  created_at timestamptz not null default now(),
  unique (owner_id, debut)
);
create table if not exists public.primes_defis (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default public.mon_etablissement() references auth.users(id) on delete cascade,
  trimestre_id uuid not null references public.primes_trimestres(id) on delete cascade,
  nom text not null check (char_length(nom) between 1 and 60),
  periode text not null default 's' check (periode in ('j', 's', 'm', 't')),
  quantite numeric not null check (quantite >= 0),
  montant numeric not null check (montant >= 0),       -- € bruts par personne à 39 h
  pour text not null default 'tous' check (pour in ('tous', 'salle', 'cuisine', 'employe')),
  employe_id uuid references public.employees(id) on delete cascade,        -- objectif d'un seul salarié
  sens text not null default 'min' check (sens in ('min', 'max')),          -- atteindre au moins / ne pas dépasser
  mode text not null default 'cumul' check (mode in ('cumul', 'releve')),   -- additionner les jours / dernier chiffre relevé
  actif boolean not null default true,
  created_at timestamptz not null default now(),
  check ((pour = 'employe') = (employe_id is not null)),
  check (sens = 'max' or quantite > 0)
);
create table if not exists public.primes_jours (
  trimestre_id uuid not null references public.primes_trimestres(id) on delete cascade,
  owner_id uuid not null default public.mon_etablissement() references auth.users(id) on delete cascade,
  jour date not null,
  ventes numeric check (ventes >= 0),                  -- HT ; vide = pas encore saisi
  quantites jsonb not null default '{}'::jsonb,        -- { id du défi : quantité vendue }
  updated_at timestamptz not null default now(),
  primary key (trimestre_id, jour)
);
create table if not exists public.primes_justifies (   -- retards justifiés : ils ne comptent pas
  pointage_id uuid primary key references public.pointages(id) on delete cascade,
  owner_id uuid not null default public.mon_etablissement() references auth.users(id) on delete cascade
);

-- ------------------------------------------------------------------ Droits : gérant et administrateurs, dans leur établissement
do $$ declare t text; begin
  foreach t in array array['primes_trimestres', 'primes_defis', 'primes_jours', 'primes_justifies'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated, service_role', t);
    execute format('drop policy if exists "primes_admin" on public.%I', t);
  end loop;
end $$;
create policy "primes_admin" on public.primes_trimestres for all to authenticated
  using (owner_id = public.mon_etablissement() and public.est_admin())
  with check (owner_id = public.mon_etablissement() and public.est_admin());
create policy "primes_admin" on public.primes_defis for all to authenticated
  using (owner_id = public.mon_etablissement() and public.est_admin())
  with check (owner_id = public.mon_etablissement() and public.est_admin()
    and (employe_id is null or exists (select 1 from public.employees e where e.id = employe_id and e.owner_id = public.mon_etablissement()))
    and exists (select 1 from public.primes_trimestres t where t.id = trimestre_id and t.owner_id = public.mon_etablissement()));
create policy "primes_admin" on public.primes_jours for all to authenticated
  using (owner_id = public.mon_etablissement() and public.est_admin())
  with check (owner_id = public.mon_etablissement() and public.est_admin()
    and exists (select 1 from public.primes_trimestres t where t.id = trimestre_id and t.owner_id = public.mon_etablissement()));
create policy "primes_admin" on public.primes_justifies for all to authenticated
  using (owner_id = public.mon_etablissement() and public.est_admin())
  with check (owner_id = public.mon_etablissement() and public.est_admin()
    and exists (select 1 from public.pointages p where p.id = pointage_id and p.owner_id = public.mon_etablissement()));

-- Trimestre clôturé : plus rien ne bouge (sauf réouverture par primes_cloturer) ; pas deux trimestres qui se chevauchent
create or replace function public.primes_garde() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_id uuid; clos boolean;
begin
  if tg_table_name = 'primes_trimestres' then
    if tg_op <> 'INSERT' and old.cloture_le is not null and coalesce(current_setting('primes.rouvrir', true), '') <> 'oui' then
      raise exception 'Ce trimestre est clôturé : rouvre-le pour le modifier.';
    end if;
    if tg_op <> 'DELETE' then
      if (tg_op = 'INSERT' and new.cloture_le is not null)
         or (tg_op = 'UPDATE' and new.cloture_le is distinct from old.cloture_le and coalesce(current_setting('primes.rouvrir', true), '') <> 'oui') then
        raise exception 'La clôture passe par le bouton Valider les primes.';
      end if;
      if exists (select 1 from primes_trimestres t where t.owner_id = new.owner_id and t.id <> new.id
                 and t.debut < (new.debut + interval '3 months')::date and new.debut < (t.debut + interval '3 months')::date) then
        raise exception 'Un autre trimestre couvre déjà ces dates.';
      end if;
    end if;
  else
    v_id := case when tg_op = 'DELETE' then old.trimestre_id else new.trimestre_id end;
    select t.cloture_le is not null into clos from primes_trimestres t where t.id = v_id;
    if clos then raise exception 'Ce trimestre est clôturé : rouvre-le pour le modifier.'; end if;
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;
drop trigger if exists primes_garde on public.primes_trimestres;
create trigger primes_garde before insert or update or delete on public.primes_trimestres for each row execute function public.primes_garde();
drop trigger if exists primes_garde on public.primes_defis;
create trigger primes_garde before insert or update or delete on public.primes_defis for each row execute function public.primes_garde();
drop trigger if exists primes_garde on public.primes_jours;
create trigger primes_garde before insert or update or delete on public.primes_jours for each row execute function public.primes_garde();

-- ------------------------------------------------------------------ Calculs internes (jamais appelables depuis l'appli)
-- Les jours du trimestre : objectif du jour (objectif du mois réparti selon la force des jours ; fériés chômés = fermé)
create or replace function public.primes_base(p_id uuid)
returns table (jour date, ouvert boolean, objectif numeric, ventes numeric, quantites jsonb)
language sql stable security definer set search_path = public as $$
  with t as (select * from primes_trimestres where id = p_id),
  j as (
    select d::date as jour, (extract(year from d) * 12 + extract(month from d) - extract(year from t.debut) * 12 - extract(month from t.debut))::int + 1 as mois,
      case when exists (select 1 from feries_annee f where f.owner_id = t.owner_id and d::date = any (f.chomes)) then 0
        else t.poids[extract(isodow from d)::int] end as poids, t.objectifs
    from t, generate_series(t.debut, t.debut + interval '3 months' - interval '1 day', interval '1 day') d
  )
  select j.jour, j.poids > 0,
    case when j.poids > 0 then j.objectifs[j.mois] * j.poids / sum(j.poids) over (partition by j.mois) else 0 end,
    pj.ventes, coalesce(pj.quantites, '{}'::jsonb)
  from j left join primes_jours pj on pj.trimestre_id = p_id and pj.jour = j.jour;
$$;

-- L'équipe concernée : salle, cuisine et autres postes (pas la direction). f = heures du contrat sur 39 h × temps de présence.
-- Une absence (maladie, congés, maternité, grève…) ne réduit jamais f : seuls l'entrée et le départ comptent.
create or replace function public.primes_equipe(p_id uuid)
returns table (employee_id uuid, nom text, poste text, heures numeric, f numeric)
language sql stable security definer set search_path = public as $$
  with t as (select owner_id, debut, (debut + interval '3 months')::date - 1 as fin from primes_trimestres where id = p_id),
  r as (
    select g.employee_id, bool_or(g.categorie = 'salarie') as salarie, min(g.date_entree) as entree,
      case when bool_or(g.date_sortie is null) then null else max(g.date_sortie) end as sortie
    from registre g, t where g.owner_id = t.owner_id and g.employee_id is not null group by 1
  ),
  e as (
    select e.id, trim(e.first_name || ' ' || coalesce(left(nullif(e.last_name, ''), 1) || '.', '')) as nom, e.role, e.weekly_hours,
      greatest(0, least(coalesce(r.sortie, t.fin), t.fin) - greatest(coalesce(r.entree, t.debut), t.debut) + 1)::numeric / (t.fin - t.debut + 1) as presence
    from t join employees e on e.owner_id = t.owner_id left join r on r.employee_id = e.id
    where e.role <> 'direction' and coalesce(r.salarie, true) and (e.active or r.sortie is not null)
  )
  select id, nom, role, weekly_hours, least(weekly_hours / 39, 1) * presence from e where weekly_hours > 0 and presence > 0;
$$;

-- Retards d'arrivée (même règle que js/compteurs.js : chaque arrivée va au créneau prévu le plus proche, la première compte)
create or replace function public.primes_retards(p_id uuid, p_jour date)
returns table (pointage_id uuid, employee_id uuid, jour date, mois int, minutes int, justifie boolean, compte boolean)
language sql stable security definer set search_path = public as $$
  with t as (select * from primes_trimestres where id = p_id),
  a as (
    select p.id, p.employee_id, p.day, p.start_at, s.id as creneau,
      round(extract(epoch from (p.start_at - ((s.day + s.start_time) at time zone 'Europe/Paris'))) / 60)::int as mn,
      row_number() over (partition by p.id order by abs(extract(epoch from (p.start_at - ((s.day + s.start_time) at time zone 'Europe/Paris')))), s.start_time) as rang
    from t join pointages p on p.owner_id = t.owner_id and p.day between t.debut and least(p_jour, (t.debut + interval '3 months')::date - 1)
      join shifts s on s.employee_id = p.employee_id and s.day = p.day
  ),
  b as (select a.*, row_number() over (partition by a.creneau order by a.start_at) as premier from a where rang = 1)
  select b.id, b.employee_id, b.day,
    ((extract(year from b.day) - extract(year from t.debut)) * 12 + extract(month from b.day) - extract(month from t.debut))::int + 1,
    b.mn, j.pointage_id is not null, j.pointage_id is null
  from b cross join t left join primes_justifies j on j.pointage_id = b.id
  where b.premier = 1 and b.mn > t.tolerance;
$$;

-- À qui s'adresse un objectif : toute l'équipe, un poste ou un seul salarié
create or replace function public.primes_concerne(p_pour text, p_cible uuid, p_poste text, p_employe uuid) returns boolean
language sql immutable as $$ select p_pour = 'tous' or p_pour = p_poste or (p_pour = 'employe' and p_cible = p_employe) $$;

-- Les objectifs (« défis ») : avancée de la période en cours et nombre de fois gagnés
--  - cumul : on additionne les chiffres de chaque jour ; releve : le dernier chiffre noté compte (un pourcentage, une note) ;
--  - min : gagné dès que la cible est atteinte ; max : gagné seulement en fin de période, si tout a été noté et que la cible n'est pas dépassée ;
--  - cible réduite pour une semaine incomplète et, pour un objectif personnel, en proportion des absences acceptées du salarié.
drop function if exists public.primes_defis_etat(uuid, date);
create function public.primes_defis_etat(p_id uuid, p_jour date)
returns table (id uuid, nom text, periode text, montant numeric, pour text, employe_id uuid, sens text, mode text, fait numeric, cible numeric, gagne boolean, gagnes int)
language sql stable security definer set search_path = public as $$
  with cle as (
    select d.*, b.jour, b.ouvert, (b.quantites->>d.id::text)::numeric as q,
      b.ouvert and not (d.pour = 'employe' and exists (select 1 from requests r where r.employee_id = d.employe_id and r.status = 'acceptee'
        and r.type not in ('soiree', 'indispo') and b.jour between r.date_from and r.date_to)) as utile,
      case d.periode when 'j' then b.jour when 's' then date_trunc('week', b.jour)::date when 'm' then date_trunc('month', b.jour)::date else t.debut end as k,
      case d.periode when 'j' then p_jour when 's' then date_trunc('week', p_jour)::date when 'm' then date_trunc('month', p_jour)::date else t.debut end as k0,
      (select count(*) from unnest(t.poids) x where x > 0) as semaine
    from primes_trimestres t join primes_defis d on d.trimestre_id = t.id and d.actif cross join primes_base(t.id) b where t.id = p_id
  ),
  g as (
    select c.id, c.k, c.k = c.k0 as encours, c.sens, count(*) filter (where c.utile) as utiles,
      case c.mode when 'cumul' then coalesce(sum(c.q) filter (where c.jour <= p_jour), 0)
        else (array_agg(c.q order by c.jour desc) filter (where c.jour <= p_jour and c.q is not null))[1] end as fait,
      case when c.sens = 'max' or c.mode = 'releve' then max(c.quantite)
        when c.periode = 's' then ceil(max(c.quantite) * count(*) filter (where c.utile) / greatest(max(c.semaine), 1))
        when c.pour = 'employe' then ceil(max(c.quantite) * count(*) filter (where c.utile) / greatest(count(*) filter (where c.ouvert), 1))
        else max(c.quantite) end as cible,
      coalesce(max(c.jour) filter (where c.utile) <= p_jour, false) as finie,
      case c.mode when 'cumul' then coalesce(bool_and(c.q is not null) filter (where c.utile), false) else count(c.q) > 0 end as complet
    from cle c group by c.id, c.k, c.k0, c.sens, c.mode, c.periode, c.pour
  ),
  r as (select g.*, g.utiles > 0 and case g.sens when 'min' then g.cible > 0 and coalesce(g.fait >= g.cible, false) else g.finie and g.complet and coalesce(g.fait <= g.cible, false) end as ok from g)
  select d.id, d.nom, d.periode, d.montant, d.pour, d.employe_id, d.sens, d.mode,
    max(r.fait) filter (where r.encours), coalesce(max(r.cible) filter (where r.encours), d.quantite),
    coalesce(bool_or(r.ok) filter (where r.encours), false), count(*) filter (where r.ok)::int
  from primes_defis d join r on r.id = d.id group by d.id order by d.created_at;
$$;

-- La cagnotte un jour donné
create or replace function public.primes_cagnotte(p_id uuid, p_jour date) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare t primes_trimestres; v numeric; o numeric; cout numeric; avance numeric; marge numeric := 0; base numeric; plafond numeric; defis numeric; kd numeric := 1; dernier date; reste int; tot numeric;
begin
  select * into t from primes_trimestres where id = p_id;
  select coalesce(sum(b.ventes) filter (where b.ventes is not null), 0), coalesce(sum(b.objectif) filter (where b.ventes is not null), 0), max(b.jour) filter (where b.ventes is not null)
    into v, o, dernier from primes_base(p_id) b where b.jour <= p_jour;
  select count(*) into reste from primes_base(p_id) b where b.ouvert and b.ventes is null and b.jour > coalesce(dernier, t.debut - 1);
  select sum(x) into tot from unnest(t.objectifs) x;
  cout := coalesce(t.cout_reel, t.cout_prevu);
  avance := v - o;
  -- marge gagnée au-dessus de la marge attendue sur l'objectif (1 % retiré pour les frais de carte bancaire)
  if avance > 0 then marge := greatest(0, v * (99 - cout) / 100 - o * (99 - t.cout_prevu) / 100); end if;
  base := marge * t.part / 100 / t.charge;
  plafond := marge * greatest(t.maximum, t.part) / 100 / t.charge;
  select coalesce(sum(d.gagnes * d.montant * e.f), 0) into defis
    from primes_defis_etat(p_id, p_jour) d join primes_equipe(p_id) e on primes_concerne(d.pour, d.employe_id, e.poste, e.employee_id);
  if defis > 0 then kd := least(1, (plafond - base) / defis); end if;
  return jsonb_build_object('ventes', round(v, 2), 'objectif_a_ce_jour', round(o, 2), 'objectif', tot, 'avance', round(avance, 2),
    'avance_pct', case when tot > 0 then round(avance / tot * 100, 2) else 0 end, 'marge', round(marge, 2), 'base', base, 'kd', kd,
    'brut', round(base + defis * kd, 2), 'dernier', dernier, 'jours_restants', reste,
    -- niveau du bocal : plein quand le trimestre dépasse l'objectif de 10 %
    'niveau', case when tot > 0 and t.part > 0 then round(least(1, (base + defis * kd) / nullif(tot * 0.1 * (99 - t.cout_prevu) / 100 * t.part / 100 / t.charge, 0)), 3) else 0 end);
end $$;

-- La part de chacun
create or replace function public.primes_parts(p_id uuid, p_jour date)
returns table (employee_id uuid, nom text, poste text, heures numeric, equipe numeric, ponctualite numeric, defis numeric, total numeric, mois_ok boolean[])
language sql stable security definer set search_path = public as $$
  with t as (select * from primes_trimestres where id = p_id),
  c as (select (x->>'base')::numeric as base, (x->>'kd')::numeric as kd from (select primes_cagnotte(p_id, p_jour) as x) y),
  e as (select e.*, e.f / nullif(sum(e.f) over (), 0) as quote from primes_equipe(p_id) e),
  m as (
    select e.employee_id, array_agg(coalesce(r.n, 0) <= t.retards_acceptes order by g.m) as ok
    from e cross join t cross join generate_series(1, 3) g(m)
      left join (select r.employee_id, r.mois, count(*) as n from primes_retards(p_id, p_jour) r where r.compte group by 1, 2) r on r.employee_id = e.employee_id and r.mois = g.m
    group by 1
  ),
  d as (select e.employee_id, sum(d.gagnes * d.montant) as brut from e join primes_defis_etat(p_id, p_jour) d on primes_concerne(d.pour, d.employe_id, e.poste, e.employee_id) group by 1),
  p as (
    select e.employee_id, e.nom, e.poste, e.heures, m.ok,
      round(c.base * e.quote * (1 - t.ponctualite / 100), 2) as a,
      round(c.base * e.quote * t.ponctualite / 100 * (select count(*) from unnest(m.ok) x where x) / 3, 2) as b,
      round(coalesce(d.brut, 0) * e.f * c.kd, 2) as q
    from e cross join t cross join c join m on m.employee_id = e.employee_id left join d on d.employee_id = e.employee_id
  )
  select employee_id, nom, poste, heures, a, b, q, a + b + q, ok from p order by nom;
$$;

-- p_employe : les objectifs personnels de ce salarié seulement (null = tous, pour le gérant)
create or replace function public.primes_regles(p_id uuid, p_employe uuid default null) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('debut', t.debut, 'fin', (t.debut + interval '3 months')::date - 1, 'objectif', (select sum(x) from unnest(t.objectifs) x),
    'cout_prevu', t.cout_prevu, 'part', t.part, 'maximum', greatest(t.maximum, t.part), 'charge', t.charge, 'ponctualite', t.ponctualite, 'tolerance', t.tolerance,
    'retards_acceptes', t.retards_acceptes, 'montrer_ca', t.montrer_ca,
    'defis', (select coalesce(jsonb_agg(jsonb_build_object('nom', d.nom, 'periode', d.periode, 'quantite', d.quantite, 'montant', d.montant, 'pour', d.pour, 'employe_id', d.employe_id, 'sens', d.sens, 'mode', d.mode) order by d.created_at), '[]')
      from primes_defis d where d.trimestre_id = t.id and d.actif and (p_employe is null or d.employe_id is null or d.employe_id = p_employe)))
  from primes_trimestres t where t.id = p_id;
$$;

-- ------------------------------------------------------------------ Gérant et administrateurs
create or replace function public.primes_gerant(p_id uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare t primes_trimestres; j date := (now() at time zone 'Europe/Paris')::date; fin date;
begin
  select * into t from primes_trimestres where id = p_id and owner_id = public.mon_etablissement();
  if t.id is null or not public.est_admin() then raise exception 'Réservé au gérant et aux administrateurs.'; end if;
  fin := (t.debut + interval '3 months')::date - 1; j := least(j, fin);
  return jsonb_build_object('cagnotte', public.primes_cagnotte(p_id, j), 'regles', public.primes_regles(p_id),
    'parts', case when t.cloture_le is not null then t.resultat->'parts' else (select coalesce(jsonb_agg(to_jsonb(p)), '[]') from primes_parts(p_id, j) p) end,
    'jours', (select jsonb_agg(jsonb_build_object('jour', b.jour, 'ouvert', b.ouvert, 'objectif', round(b.objectif, 2), 'ventes', b.ventes, 'quantites', b.quantites) order by b.jour) from primes_base(p_id) b),
    'defis', (select coalesce(jsonb_agg(to_jsonb(d)), '[]') from primes_defis_etat(p_id, j) d),
    'retards', (select coalesce(jsonb_agg(to_jsonb(r) || jsonb_build_object('nom', e.first_name) order by r.jour desc), '[]') from primes_retards(p_id, j) r join employees e on e.id = r.employee_id and e.role <> 'direction'),
    'equipe', (select coalesce(jsonb_agg(jsonb_build_object('id', q.employee_id, 'nom', q.nom, 'poste', q.poste) order by q.nom), '[]') from primes_equipe(p_id) q),
    'etp', (select coalesce(sum(f), 0) from primes_equipe(p_id)));
end $$;

-- Valider les primes : seulement une fois le trimestre fini, toutes les ventes saisies et le coût de l'inventaire connu
create or replace function public.primes_cloturer(p_id uuid, p_oui boolean default true) returns void
language plpgsql security definer set search_path = public as $$
declare t primes_trimestres; fin date; manque int;
begin
  select * into t from primes_trimestres where id = p_id and owner_id = public.mon_etablissement();
  if t.id is null or not public.est_admin() then raise exception 'Réservé au gérant et aux administrateurs.'; end if;
  perform set_config('primes.rouvrir', 'oui', true);
  if not p_oui then
    update primes_trimestres set cloture_le = null, resultat = null where id = p_id;
  else
    if t.cloture_le is not null then raise exception 'Ce trimestre est déjà clôturé.'; end if;
    fin := (t.debut + interval '3 months')::date - 1;
    if (now() at time zone 'Europe/Paris')::date <= fin then raise exception 'Le trimestre n''est pas terminé.'; end if;
    select count(*) into manque from primes_base(p_id) b where b.ouvert and b.ventes is null;
    if manque > 0 then raise exception 'Il manque les ventes de % jour(s).', manque; end if;
    if t.cout_reel is null then raise exception 'Saisis d''abord le coût des produits de l''inventaire.'; end if;
    update primes_trimestres set cloture_le = now(),
      resultat = jsonb_build_object('cagnotte', public.primes_cagnotte(p_id, fin), 'parts', (select coalesce(jsonb_agg(to_jsonb(p)), '[]') from primes_parts(p_id, fin) p))
      where id = p_id;
  end if;
  perform set_config('primes.rouvrir', '', true);
end $$;

-- ------------------------------------------------------------------ Salarié : la cagnotte de l'équipe et sa part, rien sur les collègues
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
  return jsonb_build_object('jour', j, 'cloture', t.cloture_le is not null, 'moi', moi, 'regles', primes_regles(t.id, e.id),
    'cagnotte', case when t.montrer_ca then c - 'marge' - 'base' - 'ventes' else c - 'marge' - 'base' - 'ventes' - 'avance' - 'objectif_a_ce_jour' - 'objectif' end,
    'defis', (select coalesce(jsonb_agg(to_jsonb(d)), '[]') from primes_defis_etat(t.id, j) d where primes_concerne(d.pour, d.employe_id, e.role, e.id)),
    'retards', (select coalesce(jsonb_agg(jsonb_build_object('jour', r.jour, 'minutes', r.minutes, 'justifie', r.justifie) order by r.jour), '[]') from primes_retards(t.id, j) r where r.employee_id = e.id),
    'historique', (select coalesce(jsonb_agg(jsonb_build_object('jour', h.jour, 'brut', (primes_cagnotte(t.id, h.jour)->>'brut')::numeric) order by h.jour), '[]')
      from (select b.jour from primes_base(t.id) b where b.ventes is not null and b.jour <= j order by b.jour desc limit 14) h));
end $$;

-- ------------------------------------------------------------------ Tablette : après le pointage d'arrivée. Ni part ni objectif personnel.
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
    'objectif_jour', case when t.montrer_ca then (select round(b.objectif, 2) from primes_base(t.id) b where b.jour = j) end,
    'cagnotte', case when t.montrer_ca then c - 'marge' - 'base' - 'ventes' else c - 'marge' - 'base' - 'ventes' - 'avance' - 'objectif_a_ce_jour' - 'objectif' end,
    'defis', (select coalesce(jsonb_agg(to_jsonb(d)), '[]') from primes_defis_etat(t.id, j) d where d.pour in ('tous', e.role)));
end $$;

-- ------------------------------------------------------------------ Export complet des données (v21) : ajout des primes
create or replace function public.etablissement_export() returns json
language plpgsql security definer set search_path = public as $$
declare o uuid := public.mon_etablissement(); r jsonb := '{}'::jsonb; t text; n jsonb;
begin
  if o is null or not public.est_admin() then raise exception 'Réservé au gérant et aux administrateurs.'; end if;
  foreach t in array array['etablissements', 'reglages', 'employeur', 'employees', 'shifts', 'published_weeks', 'planning_jours', 'horaires_restaurant',
      'requests', 'pointages', 'releves', 'salaires', 'registre', 'registre_historique', 'bulletins', 'mutuelle', 'mutuelle_salaries', 'feries_annee', 'acceptations',
      'primes_trimestres', 'primes_defis', 'primes_jours', 'primes_justifies'] loop
    if to_regclass('public.' || t) is null then continue; end if;
    execute format('select coalesce(jsonb_agg(to_jsonb(x) - %L - %L - %L), ''[]''::jsonb) from public.%I x where x.owner_id = $1', 'pin_hash', 'token_hash', 'code_hash', t) into n using o;
    r := r || jsonb_build_object(t, n);
  end loop;
  return json_build_object('logiciel', 'Schedule', 'exporte_le', now(), 'etablissement', o, 'donnees', r,
    'note', 'Export complet des données de l''établissement (format JSON ouvert). Les codes d''accès et mots de passe ne sont jamais exportés. Les fichiers déposés (justificatifs, bulletins) sont téléchargeables depuis l''appli.');
end $$;

revoke all on function public.primes_garde(), public.primes_base(uuid), public.primes_equipe(uuid), public.primes_retards(uuid, date), public.primes_defis_etat(uuid, date),
  public.primes_cagnotte(uuid, date), public.primes_parts(uuid, date), public.primes_regles(uuid, uuid), public.primes_concerne(text, uuid, text, uuid), public.primes_gerant(uuid), public.primes_cloturer(uuid, boolean),
  public.primes_moi(), public.primes_pointeuse(text, uuid) from public, anon, authenticated;
grant execute on function public.primes_gerant(uuid), public.primes_cloturer(uuid, boolean), public.primes_moi() to authenticated;
grant execute on function public.primes_pointeuse(text, uuid) to anon, authenticated;

select 'Schedule v25 installée : cagnotte de primes au trimestre' as resultat;
