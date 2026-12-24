-- =====================================================================
-- Schedule v29 : le GPS du restaurant — à exécuter après v28.sql, ré-exécutable. Aucune donnée n'est effacée.
--  - Deux chiffres par an (point mort, objectif) deviennent une route jour par jour : saison, jour de la semaine, vacances, événements.
--  - « Il se passe quelque chose » (gps_decisions) : embauche, investissement, coup dur, fermeture, charge en moins. Le point mort ET l'objectif
--    bougent du même montant, à partir de la date de la décision : les jours passés ne changent jamais.
--  - Un trimestre déjà montré à l'équipe ou commencé garde son objectif de prime : la suite est répartie sur les trimestres suivants (règle de la v26).
-- =====================================================================
alter table public.primes_annees add column if not exists facteurs jsonb not null default '{}'::jsonb;     -- { "2027-02-14": 1.15 } : vacances, fêtes, événements (js/evenements.js)
alter table public.primes_trimestres add column if not exists jours jsonb;                                 -- poids de chaque jour, figé avec le trimestre

create table if not exists public.gps_decisions (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default public.mon_etablissement() references auth.users(id) on delete cascade,
  annee_id uuid not null references public.primes_annees(id) on delete cascade,
  type text not null check (type in ('embauche', 'investissement', 'coup_dur', 'fermeture', 'economie')),
  nom text not null default '' check (char_length(nom) <= 80),
  montant numeric not null default 0 check (montant >= 0 and montant <= 10000000),     -- € hors taxes, toujours positif
  par text not null default 'mois' check (par in ('mois', 'fois')),
  debut date not null,
  fin date check (fin >= debut),
  marge numeric not null default 0.67 check (marge between 0.05 and 1),                 -- ce qui reste sur 1 € vendu, au moment de la décision
  effet numeric not null default 0,                                                    -- ventes en plus (ou en moins) sur l'année
  depuis date not null default (now() at time zone 'Europe/Paris')::date,              -- les jours d'avant ne bougent pas
  cree_le timestamptz not null default clock_timestamp()
);
create index if not exists gps_decisions_annee on public.gps_decisions (annee_id, cree_le);
alter table public.gps_decisions enable row level security;
revoke all on public.gps_decisions from anon, authenticated;
grant select on public.gps_decisions to authenticated;                                  -- écrit seulement par gps_decider et gps_annuler
drop policy if exists gps_admin on public.gps_decisions;
create policy gps_admin on public.gps_decisions for select to authenticated using (owner_id = public.mon_etablissement() and public.est_admin());

-- Ce qui reste sur 1 € vendu, une fois les produits et les frais de carte payés
create or replace function public.gps_marge(o uuid) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare v numeric; m numeric; n int := 0; g copilote_reglages; auj date := (now() at time zone 'Europe/Paris')::date;
begin
  select * into g from copilote_reglages where owner_id = o;
  begin
    select sum((x->>'v')::numeric), sum((x->>'mat')::numeric), count(*) into v, m, n
      from jsonb_array_elements(public.copilote_donnees(auj - 120, auj)->'jours') x where (x->>'v')::numeric > 0 and x->>'mat' is not null;
  exception when others then n := 0;
  end;
  if n >= 20 and m > 0 then return jsonb_build_object('taux', round(greatest(.05, least(.95, 1 - m / v - coalesce(g.frais_carte, 1) / 100)), 3), 'source', 'tes vraies ventes et tes fiches techniques'); end if;
  return jsonb_build_object('taux', round(greatest(.05, 1 - (coalesce(g.cout_matiere, 32) + coalesce(g.frais_carte, 1)) / 100), 3), 'source', case when g.valide then 'tes réglages' else 'ton business plan' end);
end $$;

-- La route : ce qu'il faut vendre chaque jour, hors taxes, pour l'objectif et pour le point mort. p_plus : une décision à essayer sans l'enregistrer.
create or replace function public.gps_route(p_id uuid, p_plus public.gps_decisions default null)
returns table (jour date, objectif numeric, point_mort numeric)
language plpgsql stable security definer set search_path = public as $$
declare a primes_annees; n int; j date[]; b numeric[]; o numeric[]; p numeric[]; d gps_decisions; tot numeric; lo numeric; lp numeric; i int; s int;
begin
  select * into a from primes_annees where id = p_id; if a.id is null then return; end if;
  -- départ : saison du mois, puis poids des jours du mois (jour de la semaine × vacances et événements) ; férié chômé = 0
  with x as (select g::date as jr, a.saison[extract(month from g)::int] as sais, case when exists (select 1 from feries_annee f where f.owner_id = a.owner_id and g::date = any (f.chomes)) then 0
        else a.poids[extract(isodow from g)::int] * coalesce((a.facteurs->>(g::date)::text)::numeric, 1) end as w
      from generate_series(a.debut, a.debut + interval '1 year' - interval '1 day', interval '1 day') g),
    y as (select jr, w, sais, sum(w) over (partition by date_trunc('month', jr)) as wm from x),
    z as (select jr, case when wm > 0 then sais * w / wm else 0 end as q from y)
  select array_agg(jr order by jr), array_agg(q / nullif((select sum(q) from z), 0) order by jr) into j, b from z;
  n := array_length(j, 1); if b[1] is null then return; end if;
  o := array(select x * a.objectif from unnest(b) with ordinality u(x, k) order by k);
  p := array(select x * a.point_mort from unnest(b) with ordinality u(x, k) order by k);
  for d in select * from (select * from gps_decisions where annee_id = p_id union all select (p_plus).* where (p_plus).annee_id = p_id) q order by q.cree_le loop
    s := greatest(1, greatest(d.debut, d.depuis) - a.debut + 1); lo := 0; lp := 0;
    if d.type = 'fermeture' then
      s := greatest(1, d.depuis - a.debut + 1);
      for i in greatest(1, d.debut - a.debut + 1) .. least(n, coalesce(d.fin, d.debut) - a.debut + 1) loop lo := lo + o[i]; lp := lp + p[i]; o[i] := 0; p[i] := 0; b[i] := 0; end loop;
    else lo := d.effet; lp := d.effet; end if;
    if s > n then continue; end if;
    select sum(x) into tot from unnest(b[s:n]) x;
    if coalesce(tot, 0) <= 0 then continue; end if;
    for i in s .. n loop o[i] := greatest(0, o[i] + lo * b[i] / tot); p[i] := greatest(0, p[i] + lp * b[i] / tot); end loop;
  end loop;
  return query select u.x, round(u.y, 4), round(u.z, 4) from unnest(j, o, p) u(x, y, z);
end $$;

-- Objectif du jour dans un trimestre : poids figés avec le trimestre ; jour de fermeture annoncée = 0
create or replace function public.primes_base(p_id uuid)
returns table (jour date, ouvert boolean, objectif numeric, ventes numeric, quantites jsonb)
language sql stable security definer set search_path = public as $$
  with t as (select * from primes_trimestres where id = p_id),
  j as (
    select d::date as jour, (extract(year from d) * 12 + extract(month from d) - extract(year from t.debut) * 12 - extract(month from t.debut))::int + 1 as mois,
      case when exists (select 1 from feries_annee f where f.owner_id = t.owner_id and d::date = any (f.chomes))
          or exists (select 1 from gps_decisions g where g.owner_id = t.owner_id and g.type = 'fermeture' and d::date between g.debut and coalesce(g.fin, g.debut)) then 0
        else coalesce((t.jours->>(d::date)::text)::numeric, t.poids[extract(isodow from d)::int]) end as poids, t.objectifs
    from t, generate_series(t.debut, t.debut + interval '3 months' - interval '1 day', interval '1 day') d
  )
  select j.jour, j.poids > 0,
    case when j.poids > 0 then j.objectifs[j.mois] * j.poids / sum(j.poids) over (partition by j.mois) else 0 end,
    pj.ventes, coalesce(pj.quantites, '{}'::jsonb)
  from j left join primes_jours pj on pj.trimestre_id = p_id and pj.jour = j.jour;
$$;

-- Les 12 mois (v26), maintenant tirés de la route
create or replace function public.primes_annee_mois(p_id uuid, p_debut boolean default false)
returns table (n int, mois date, trimestre date, depart numeric, ajuste numeric, realise numeric, fige boolean, trimestre_id uuid)
language sql stable security definer set search_path = public as $$
  with a as (select * from primes_annees where id = p_id),
  auj as (select (now() at time zone 'Europe/Paris')::date as j),
  r0 as (select date_trunc('month', r.jour)::date as mois, sum(r.objectif) as o, sum(r.point_mort) as p from gps_route(p_id) r group by 1),
  m as (
    select g.n, r0.mois, (a.debut + make_interval(months => (g.n - 1) / 3 * 3))::date as trimestre, (g.n - 1) % 3 + 1 as rang, r0.o as force, r0.p as mort
    from a cross join generate_series(1, 12) g(n) join r0 on r0.mois = (a.debut + make_interval(months => g.n - 1))::date
  ),
  t as (
    select t.id, t.debut, t.objectifs, t.publie or t.cloture_le is not null or (t.debut <= auj.j and not p_debut) as fige,
      case when auj.j > (t.debut + interval '3 months')::date - 1 and v.tot is not null then v.tot else greatest(coalesce(v.tot, 0), (select sum(o) from unnest(t.objectifs) o)) end as compte
    from a join primes_trimestres t on t.owner_id = a.owner_id and t.debut in (select trimestre from m) cross join auj
      left join lateral (select sum(j.ventes) as tot from primes_jours j where j.trimestre_id = t.id) v on true
  ),
  f as (select sum(m.force) as tout, sum(m.force) filter (where not coalesce(t.fige, false)) as libre from m left join t on t.debut = m.trimestre),
  r as (select (select tout from f) - coalesce((select sum(t.compte) from t where t.fige), 0) as reste)
  select m.n, m.mois, m.trimestre, round(m.force, 0),
    case when coalesce(t.fige, false) then t.objectifs[m.rang] else round(greatest(r.reste * m.force / nullif(f.libre, 0), m.mort), 0) end,
    (select sum(j.ventes) from primes_jours j where j.trimestre_id = t.id and date_trunc('month', j.jour)::date = m.mois),
    coalesce(t.fige, false), t.id
  from m cross join f cross join r left join t on t.debut = m.trimestre order by m.n;
$$;

create or replace function public.primes_annee_appliquer(p_id uuid, p_debut boolean default false) returns int
language plpgsql security definer set search_path = public as $$
declare a primes_annees; d primes_trimestres; x record; n int := 0; r jsonb; jj jsonb;
begin
  select * into a from primes_annees where id = p_id and owner_id = public.mon_etablissement();
  if a.id is null or not public.est_admin() then raise exception 'Réservé au gérant et aux administrateurs.'; end if;
  if (select sum(f) from unnest(a.saison) f) <= 0 or (select sum(f) from unnest(a.poids) f) <= 0 then raise exception 'Il faut au moins un mois et un jour ouverts.'; end if;
  select jsonb_object_agg(g.jour, round(g.objectif, 2)) into r from gps_route(p_id) g;
  for x in select m.trimestre, m.trimestre_id, array_agg(m.ajuste order by m.n) as objectifs from primes_annee_mois(p_id, p_debut) m where not m.fige group by 1, 2 order by 1 loop
    select jsonb_object_agg(k, v) into jj from jsonb_each(r) e(k, v) where k >= x.trimestre::text and k < ((x.trimestre + interval '3 months')::date)::text;
    if x.trimestre_id is not null then
      update primes_trimestres set objectifs = x.objectifs, poids = a.poids, jours = jj where id = x.trimestre_id and (objectifs, poids, jours) is distinct from (x.objectifs, a.poids, jj);
    else
      -- nouveau trimestre : mêmes règles que le dernier créé
      select * into d from primes_trimestres where owner_id = a.owner_id order by debut desc limit 1;
      if d.id is null then insert into primes_trimestres (owner_id, debut, objectifs, poids, jours) values (a.owner_id, x.trimestre, x.objectifs, a.poids, jj);
      else insert into primes_trimestres (owner_id, debut, objectifs, poids, jours, cout_prevu, part, maximum, charge, ponctualite, tolerance, retards_acceptes, montrer_ca)
        values (a.owner_id, x.trimestre, x.objectifs, a.poids, jj, d.cout_prevu, d.part, d.maximum, d.charge, d.ponctualite, d.tolerance, d.retards_acceptes, d.montrer_ca);
      end if;
    end if;
    n := n + 1;
  end loop;
  return n;
end $$;

-- Prépare une décision : ventes en plus à faire cette année = coût de l'année ÷ ce qui reste sur 1 € vendu
create or replace function public.gps_preparer(p_annee uuid, p jsonb) returns public.gps_decisions
language plpgsql volatile security definer set search_path = public as $$
declare a primes_annees; d gps_decisions; fin_an date; mois numeric; auj date := (now() at time zone 'Europe/Paris')::date;
begin
  select * into a from primes_annees where id = p_annee and owner_id = public.mon_etablissement();
  if a.id is null or not public.est_admin() then raise exception 'Réservé au gérant et aux administrateurs.'; end if;
  fin_an := (a.debut + interval '1 year')::date - 1;
  d.id := gen_random_uuid(); d.owner_id := a.owner_id; d.annee_id := a.id; d.type := p->>'type'; d.nom := left(trim(coalesce(p->>'nom', '')), 80); d.cree_le := clock_timestamp(); d.depuis := greatest(auj, a.debut);
  if d.type is null or d.type not in ('embauche', 'investissement', 'coup_dur', 'fermeture', 'economie') then raise exception 'Choisis ce qui se passe.'; end if;
  d.par := case when p->>'par' = 'fois' then 'fois' else 'mois' end; d.montant := round(coalesce((p->>'montant')::numeric, 0), 2);
  d.debut := coalesce(nullif(p->>'debut', '')::date, d.depuis); d.fin := nullif(p->>'fin', '')::date;
  if d.fin < d.debut then raise exception 'La date de fin est avant le début.'; end if;
  if d.debut > fin_an or coalesce(d.fin, fin_an) < a.debut then raise exception 'Cette date est en dehors de ton année (jusqu''au %).', to_char(fin_an, 'DD/MM/YYYY'); end if;
  d.marge := (gps_marge(a.owner_id)->>'taux')::numeric; d.effet := 0;
  if d.type = 'fermeture' then
    d.montant := 0; d.fin := coalesce(d.fin, d.debut);
    if d.fin - d.debut > 92 then raise exception 'Fermeture de plus de 3 mois : change plutôt ton objectif de l''année.'; end if;
  else
    if d.montant <= 0 then raise exception 'Indique le montant.'; end if;
    mois := case when d.par = 'fois' then 1 else (least(coalesce(d.fin, fin_an), fin_an) - greatest(d.debut, a.debut) + 1) / (365 / 12.0) end;
    d.effet := round(d.montant * greatest(0, mois) / d.marge * case when d.type = 'economie' then -1 else 1 end, 0);
  end if;
  return d;
end $$;

create or replace function public.gps_resume(p_id uuid, p_plus public.gps_decisions default null) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('objectif', round(sum(objectif)), 'point_mort', round(sum(point_mort)),
    -- moyenne des jours ouverts qui restent : ce que la décision change vraiment au quotidien
    'par_jour', round(avg(objectif) filter (where objectif > 0 and jour >= greatest((now() at time zone 'Europe/Paris')::date, coalesce((p_plus).debut, '2000-01-01')) and ((p_plus).type is distinct from 'fermeture' or jour > (p_plus).fin)))) from gps_route(p_id, p_plus);
$$;

-- Essayer sans rien enregistrer : avant, après
create or replace function public.gps_essayer(p_annee uuid, p jsonb) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare d gps_decisions; av jsonb; e gps_decisions; libre boolean;
begin
  d := gps_preparer(p_annee, p);
  e := null; e.debut := d.debut; e.fin := d.fin; e.type := d.type;                 -- même période pour comparer la moyenne par jour, sans la décision (annee_id vide)
  av := gps_resume(p_annee, e);
  select exists (select 1 from primes_annee_mois(p_annee) m where not m.fige) into libre;
  return jsonb_build_object('decision', to_jsonb(d) - 'owner_id', 'avant', av, 'apres', gps_resume(p_annee, d), 'marge', gps_marge(d.owner_id), 'trimestre_libre', libre,
    'prochain', (select min(m.trimestre) from primes_annee_mois(p_annee) m where not m.fige),
    'annee_pleine', case when d.type <> 'fermeture' and d.par = 'mois' and d.fin is null then round(d.montant * 12 / d.marge) end);
end $$;

create or replace function public.gps_decider(p_annee uuid, p jsonb) returns uuid
language plpgsql volatile security definer set search_path = public as $$
declare d gps_decisions;
begin
  d := gps_preparer(p_annee, p);
  insert into gps_decisions select (d).*;
  perform primes_annee_appliquer(p_annee);
  return d.id;
end $$;
create or replace function public.gps_annuler(p_id uuid) returns void
language plpgsql volatile security definer set search_path = public as $$
declare d gps_decisions;
begin
  if not public.est_admin() then raise exception 'Réservé au gérant et aux administrateurs.'; end if;
  delete from gps_decisions where id = p_id and owner_id = public.mon_etablissement() returning * into d;
  if d.id is null then raise exception 'Décision introuvable.'; end if;
  perform primes_annee_appliquer(d.annee_id);
end $$;

-- Où j'en suis : la route, les ventes, la couleur, le rattrapage, l'arrivée prévue
create or replace function public.gps_etat() returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare ow uuid := public.mon_etablissement(); a primes_annees; auj date := (now() at time zone 'Europe/Paris')::date; fin_an date; d jsonb; vend numeric; ob numeric; pm numeric; n int; oub int; tot jsonb; retard numeric; fin_m date; nj int; plus numeric := 0; js jsonb; der date;
begin
  if ow is null or not public.est_admin() then raise exception 'Réservé au gérant et aux administrateurs.'; end if;
  select * into a from primes_annees where owner_id = ow and debut <= auj and debut + interval '1 year' > auj order by debut desc limit 1;
  if a.id is null then select * into a from primes_annees where owner_id = ow order by (debut > auj) desc, abs(debut - auj) limit 1; end if;
  if a.id is null then return jsonb_build_object('annee', null, 'marge', gps_marge(ow)); end if;
  fin_an := (a.debut + interval '1 year')::date - 1;
  select coalesce(jsonb_object_agg(x->>'j', x->'v') filter (where x->>'v' is not null), '{}') into d
    from jsonb_array_elements(case when a.debut <= auj then public.copilote_donnees(a.debut, least(auj, fin_an))->'jours' else '[]'::jsonb end) x;
  create temp table if not exists gps_tmp (jour date, objectif numeric, point_mort numeric, v numeric) on commit drop; truncate gps_tmp;
  insert into gps_tmp select r.jour, r.objectif, r.point_mort, (d->>r.jour::text)::numeric from gps_route(a.id) r;
  select coalesce(sum(t.v), 0), coalesce(sum(t.objectif), 0), coalesce(sum(t.point_mort), 0), count(*), max(t.jour) into vend, ob, pm, n, der from gps_tmp t where t.v is not null and (t.jour < auj or t.v > 0);
  select count(*) into oub from gps_tmp t where t.v is null and t.jour < auj and t.objectif > 0;
  retard := greatest(0, ob - vend);
  -- le retard se rattrape d'ici la fin du mois, ou sur 30 jours s'il reste moins de 10 jours ouverts
  fin_m := (date_trunc('month', auj) + interval '1 month')::date - 1;
  select count(*) into nj from gps_tmp t where t.jour >= auj and t.jour <= fin_m and t.objectif > 0 and t.v is null;
  if nj < 10 then fin_m := least(fin_an, auj + 30); select count(*) into nj from gps_tmp t where t.jour >= auj and t.jour <= fin_m and t.objectif > 0 and t.v is null; end if;
  if retard > 0 and nj > 0 and n > 0 then plus := round(retard / nj, 2); end if;
  select jsonb_agg(jsonb_strip_nulls(jsonb_build_object('j', t.jour, 'o', round(t.objectif), 'p', round(t.point_mort), 'v', t.v,
    'f', case when t.objectif > 0 and t.v is null and t.jour >= auj then round(t.objectif + case when t.jour <= fin_m then plus else 0 end) end)) order by t.jour) into js from gps_tmp t;
  return jsonb_build_object('annee', jsonb_build_object('id', a.id, 'debut', a.debut, 'fin', fin_an, 'objectif_depart', a.objectif, 'point_mort_depart', a.point_mort, 'tva', a.tva),
    'total', gps_resume(a.id), 'vendu', round(vend), 'attendu', round(ob), 'mort', round(pm), 'jours_saisis', n, 'dernier', der, 'oublis', oub,
    'etat', case when auj < a.debut then 'avant' when n = 0 then 'depart' when vend >= ob * .995 then 'vert' when vend >= pm then 'orange' else 'rouge' end,
    'plus_par_jour', round(plus), 'rattrape_le', case when plus > 0 then fin_m end,
    'arrivee', case when n >= 14 and ob > 0 then round((select sum(coalesce(t.v, case when t.jour >= auj then t.objectif * vend / ob else 0 end)) from gps_tmp t)) end,
    'jours', js, 'marge', gps_marge(ow),
    'decisions', (select coalesce(jsonb_agg(to_jsonb(g) - 'owner_id' order by g.cree_le desc), '[]') from gps_decisions g where g.annee_id = a.id));
end $$;

revoke all on function public.gps_marge(uuid), public.gps_route(uuid, public.gps_decisions), public.gps_preparer(uuid, jsonb), public.gps_resume(uuid, public.gps_decisions), public.primes_base(uuid), public.primes_annee_mois(uuid, boolean),
  public.gps_essayer(uuid, jsonb), public.gps_decider(uuid, jsonb), public.gps_annuler(uuid), public.gps_etat() from public, anon, authenticated;
grant execute on function public.gps_essayer(uuid, jsonb), public.gps_decider(uuid, jsonb), public.gps_annuler(uuid), public.gps_etat() to authenticated;

select 'Schedule v29 installée : GPS du restaurant' as resultat;
