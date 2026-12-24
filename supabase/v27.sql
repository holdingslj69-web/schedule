-- =====================================================================
-- Schedule v27 : Copilote (résultat du jour, prévisions, météo, année précédente) — à exécuter après v26.sql, ré-exécutable
--  - rassemble ce que les applis savent déjà : ventes (Brigade ou caisse, sinon saisie des Primes, sinon Copilote), coût des
--    produits et factures (Brigade), objectifs (Primes), réservations (caisse). Chaque source est facultative ;
--  - météo : MET Norway (gratuit, usage professionnel permis, licence CC BY 4.0). C'est la base qui interroge le service, jamais
--    l'appareil : aucune adresse IP ni donnée personnelle n'est transmise, seulement une position arrondie (environ 1 km).
-- Réservé au gérant et aux administrateurs. Estimations à faire valider par le comptable.
-- =====================================================================

create table if not exists public.copilote_reglages (
  owner_id uuid primary key default public.mon_etablissement() references auth.users(id) on delete cascade,
  loyer numeric not null default 0 check (loyer >= 0),                       -- par mois, HT
  fonctionnement numeric not null default 0 check (fonctionnement >= 0),     -- énergie, assurances, comptable… par mois
  remuneration numeric not null default 0 check (remuneration >= 0),         -- coût du gérant par mois, cotisations comprises
  prets numeric not null default 0 check (prets >= 0),                       -- échéances par mois
  cout_matiere numeric not null default 32 check (cout_matiere between 0 and 95),   -- % des ventes HT, quand Brigade ne le connaît pas
  frais_carte numeric not null default 1 check (frais_carte between 0 and 10),
  seuil_equipe numeric not null default 35 check (seuil_equipe between 5 and 90),   -- équipe, % des ventes à ne pas dépasser
  heures_min numeric not null default 16 check (heures_min between 0 and 200),        -- équipe, minimum d'heures par jour ouvert (hors direction)
  ouverts boolean[] not null default '{t,t,t,t,t,t,t}' check (array_length(ouverts, 1) = 7),   -- lundi … dimanche
  valide boolean not null default false,                                     -- charges vérifiées et enregistrées par le gérant (activer la météo ne suffit pas)
  meteo boolean not null default false,                                      -- activée par le gérant, qui accepte les conditions du service
  latitude numeric(5,2) not null default 45.77 check (latitude between -90 and 90),
  longitude numeric(5,2) not null default 4.85 check (longitude between -180 and 180)
);
create table if not exists public.copilote_ventes (    -- année précédente importée, ou ventes saisies ici
  owner_id uuid not null default public.mon_etablissement() references auth.users(id) on delete cascade,
  jour date not null,
  ventes numeric not null check (ventes >= 0),         -- HT
  primary key (owner_id, jour)
);
create table if not exists public.copilote_meteo (     -- une ligne par jour ; un jour passé garde la prévision du matin
  owner_id uuid not null references auth.users(id) on delete cascade,
  jour date not null,
  tmax numeric, tmin numeric, pluie numeric, symbole text,
  maj timestamptz not null default now(),
  primary key (owner_id, jour)
);
create table if not exists public.copilote_meteo_appels (
  owner_id uuid primary key references auth.users(id) on delete cascade,
  requete bigint, demande_le timestamptz, recu_le timestamptz, expire_le timestamptz, modifie text, erreur text
);

do $$ declare t text; begin
  foreach t in array array['copilote_reglages', 'copilote_ventes', 'copilote_meteo', 'copilote_meteo_appels'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant all on public.%I to service_role', t);
    execute format('drop policy if exists "copilote_admin" on public.%I', t);
  end loop;
  foreach t in array array['copilote_reglages', 'copilote_ventes'] loop
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    execute format('create policy "copilote_admin" on public.%I for all to authenticated using (owner_id = public.mon_etablissement() and public.est_admin()) with check (owner_id = public.mon_etablissement() and public.est_admin())', t);
  end loop;
end $$;
-- La météo ne s'active que par copilote_meteo_activer
revoke insert, update on public.copilote_reglages from authenticated;
grant insert (owner_id, loyer, fonctionnement, remuneration, prets, cout_matiere, frais_carte, seuil_equipe, heures_min, ouverts, valide),
  update (loyer, fonctionnement, remuneration, prets, cout_matiere, frais_carte, seuil_equipe, heures_min, ouverts, valide) on public.copilote_reglages to authenticated;

-- ------------------------------------------------------------------ Météo : demande, puis lecture de la réponse
create or replace function public.copilote_meteo_demander(p_owner uuid default null) returns void
language plpgsql security definer set search_path = public as $$
declare r record; h jsonb; n bigint;
begin
  for r in select g.owner_id, g.latitude, g.longitude, a.modifie, a.expire_le, a.demande_le from copilote_reglages g left join copilote_meteo_appels a on a.owner_id = g.owner_id
    where g.meteo and (p_owner is null or g.owner_id = p_owner)
      and coalesce(a.expire_le, '-infinity') < now() and coalesce(a.demande_le, '-infinity') < now() - interval '10 minutes' loop   -- règles du service : jamais avant l'heure d'expiration
    h := jsonb_build_object('User-Agent', 'LeBistrotCopilote/1.0 https://le-bistrot.pages.dev', 'Accept', 'application/json');
    if r.modifie is not null then h := h || jsonb_build_object('If-Modified-Since', r.modifie); end if;
    n := net.http_get(url := format('https://api.met.no/weatherapi/locationforecast/2.0/compact?lat=%s&lon=%s', r.latitude, r.longitude), headers := h, timeout_milliseconds := 15000);
    insert into copilote_meteo_appels (owner_id, requete, demande_le) values (r.owner_id, n, now())
      on conflict (owner_id) do update set requete = excluded.requete, demande_le = excluded.demande_le;
  end loop;
end $$;

-- Résumé par jour, pendant les heures d'ouverture (8 h – 23 h, heure de Paris)
create or replace function public.copilote_meteo_ranger(p_owner uuid, p_json jsonb) returns int
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  with s as (
    select (x->>'time')::timestamptz at time zone 'Europe/Paris' as t, (x#>>'{data,instant,details,air_temperature}')::numeric as temp,
      coalesce((x#>>'{data,next_1_hours,details,precipitation_amount}')::numeric, (x#>>'{data,next_6_hours,details,precipitation_amount}')::numeric, 0) as pluie,
      coalesce(x#>>'{data,next_6_hours,summary,symbol_code}', x#>>'{data,next_1_hours,summary,symbol_code}') as symbole
    from jsonb_array_elements(p_json#>'{properties,timeseries}') x
  ),
  j as (
    select t::date as jour, max(temp) as tmax, min(temp) as tmin, round(sum(pluie), 1) as pluie,
      (array_agg(symbole order by abs(extract(hour from t) - 12)) filter (where symbole is not null))[1] as symbole,
      bool_or(extract(hour from t) between 11 and 15) as midi
    from s where extract(hour from t) between 7 and 22 group by 1
  )
  insert into copilote_meteo (owner_id, jour, tmax, tmin, pluie, symbole)
    select p_owner, jour, tmax, tmin, pluie, symbole from j where midi and jour >= (now() at time zone 'Europe/Paris')::date
  on conflict (owner_id, jour) do update set tmax = excluded.tmax, tmin = excluded.tmin, pluie = excluded.pluie, symbole = excluded.symbole, maj = now()
    -- la journée en cours garde la prévision du matin : l'après-midi, le service ne donne plus que les heures restantes
    where copilote_meteo.jour > (now() at time zone 'Europe/Paris')::date or extract(hour from now() at time zone 'Europe/Paris') < 10;
  get diagnostics n = row_count;
  return n;
end $$;

create or replace function public.copilote_meteo_traiter(p_owner uuid default null) returns void
language plpgsql security definer set search_path = public as $$
declare a record; exp timestamptz; h jsonb;
begin
  for a in select c.owner_id, c.requete, r.status_code, r.content, r.headers, r.error_msg from copilote_meteo_appels c join net._http_response r on r.id = c.requete
    where p_owner is null or c.owner_id = p_owner loop
    select jsonb_object_agg(lower(k), v) into h from jsonb_each_text(coalesce(a.headers, '{}'::jsonb)) e(k, v);
    begin exp := (h->>'expires')::timestamptz; exception when others then exp := null; end;
    begin
      if a.status_code in (200, 203) then
        perform copilote_meteo_ranger(a.owner_id, a.content::jsonb);
        update copilote_meteo_appels set requete = null, recu_le = now(), expire_le = greatest(coalesce(exp, now()), now() + interval '1 hour'), modifie = h->>'last-modified', erreur = null where owner_id = a.owner_id;
      elsif a.status_code = 304 then
        update copilote_meteo_appels set requete = null, recu_le = now(), expire_le = greatest(coalesce(exp, now()), now() + interval '1 hour'), erreur = null where owner_id = a.owner_id;
      else   -- refus ou panne : on attend 6 heures avant de réessayer
        update copilote_meteo_appels set requete = null, expire_le = now() + interval '6 hours', erreur = coalesce('code ' || a.status_code, a.error_msg, 'pas de réponse') where owner_id = a.owner_id;
      end if;
    exception when others then
      update copilote_meteo_appels set requete = null, expire_le = now() + interval '6 hours', erreur = 'réponse illisible' where owner_id = a.owner_id;
    end;
  end loop;
end $$;

create or replace function public.copilote_meteo_activer(p_oui boolean) returns void
language plpgsql security definer set search_path = public as $$
declare o uuid := public.mon_etablissement();
begin
  if o is null or not public.est_admin() then raise exception 'Réservé au gérant et aux administrateurs.'; end if;
  insert into copilote_reglages (owner_id, meteo) values (o, p_oui) on conflict (owner_id) do update set meteo = excluded.meteo;
  if p_oui then perform copilote_meteo_demander(o); end if;
end $$;

do $$ begin
  perform cron.unschedule(j) from (select jobname as j from cron.job where jobname in ('copilote-meteo', 'copilote-meteo-lire')) x;
  perform cron.schedule('copilote-meteo', '23 */3 * * *', 'select public.copilote_meteo_demander()');
  perform cron.schedule('copilote-meteo-lire', '26 */3 * * *', 'select public.copilote_meteo_traiter()');
end $$;

-- ------------------------------------------------------------------ Toutes les données, jour par jour
create or replace function public.copilote_donnees(p_debut date, p_fin date) returns jsonb
language plpgsql security definer set search_path = public as $$
declare o uuid := public.mon_etablissement(); g copilote_reglages; bri jsonb := '{}'; mat jsonb := '{}'; ach jsonb := '[]'; resa jsonb := '{}'; obj jsonb := '{}'; r jsonb; ht numeric; tv numeric; tva jsonb;
begin
  if o is null or not public.est_admin() then raise exception 'Réservé au gérant et aux administrateurs.'; end if;
  if p_debut is null or p_fin is null or p_fin < p_debut or p_fin - p_debut > 900 then raise exception 'Période incorrecte.'; end if;
  perform copilote_meteo_traiter(o);
  select * into g from copilote_reglages where owner_id = o;

  if to_regclass('public.brigade_docs') is not null then
    begin
      -- ventes par jour (rapport importé ou caisse)
      select coalesce(jsonb_object_agg(d.data->>'d', jsonb_build_object('v', round(coalesce((d.data->>'ht55')::numeric, 0) + coalesce((d.data->>'ht10')::numeric, 0) + coalesce((d.data->>'ht20')::numeric, 0), 2), 'c', d.data->'couverts')), '{}')
        into bri from brigade_docs d where d.owner_id = o and d.col = 'data/users/' || o || '/inventaire/ventes' and d.data->>'per' = 'jour' and d.data->>'d' between p_debut::text and p_fin::text;
      -- coût des produits calculé par le point du soir ; ignoré si les fiches techniques couvrent moins de la moitié des ventes
      select coalesce(jsonb_object_agg(e.k, e.v->'mat') filter (where coalesce((e.v->>'couv')::numeric, (d.data->>'couverture')::numeric, 1) >= 0.5 and jsonb_typeof(e.v->'mat') = 'number'), '{}') into mat from brigade_docs d cross join lateral jsonb_each(coalesce(d.data->'jours', '{}')) e(k, v)
        where d.owner_id = o and d.col = 'data/users/' || o || '/inventaire/resume' and d.id between to_char(p_debut, 'YYYY-MM') and to_char(p_fin, 'YYYY-MM');
      -- TVA moyenne réelle : les ventes par taux des 90 derniers jours connus (5,5 %, 10 % et 20 %)
      select sum(a + b + c), sum(a * .055 + b * .1 + c * .2) into ht, tv from (
        select coalesce((d.data->>'ht55')::numeric, 0) as a, coalesce((d.data->>'ht10')::numeric, 0) as b, coalesce((d.data->>'ht20')::numeric, 0) as c
        from brigade_docs d where d.owner_id = o and d.col = 'data/users/' || o || '/inventaire/ventes' and d.data->>'per' = 'jour'
          and d.data->>'d' between (current_date - 90)::text and current_date::text) x having count(*) >= 10;
      -- factures reçues, par mois (total du document s'il est connu), moins les avoirs reçus
      select coalesce(jsonb_agg(jsonb_build_object('mois', m, 'n', n, 'total', round(total, 2)) order by m), '[]') into ach from (
        select m, sum(n) as n, sum(total) as total from (
        select left(d.data->>'d', 7) as m, 1 as n, coalesce(case when jsonb_typeof(d.data->'totalDoc') = 'number' then nullif((d.data->>'totalDoc')::numeric, 0) end, sum(case when jsonb_typeof(l->'t') = 'number' then (l->>'t')::numeric when jsonb_typeof(l->'qb') = 'number' and jsonb_typeof(l->'prix') = 'number' then (l->>'qb')::numeric * (l->>'prix')::numeric else 0 end)) as total
        from brigade_docs d left join lateral jsonb_array_elements(case when jsonb_typeof(d.data->'lignes') = 'array' then d.data->'lignes' else '[]'::jsonb end) l on true
        where d.owner_id = o and d.col = 'data/users/' || o || '/compta/factures' and d.data->>'d' between p_debut::text and (p_fin::text || 'z') group by d.id, d.data
        union all
        select to_char(to_timestamp((d.data->>'maj')::numeric / 1000) at time zone 'Europe/Paris', 'YYYY-MM'), 0, -coalesce((d.data->>'avoir')::numeric, 0)
        from brigade_docs d where d.owner_id = o and d.col = 'data/users/' || o || '/compta/litiges' and d.data->>'statut' = 'avoir' and jsonb_typeof(d.data->'maj') = 'number'
          and to_timestamp((d.data->>'maj')::numeric / 1000) at time zone 'Europe/Paris' between p_debut::timestamp and (p_fin + 1)::timestamp) y group by m) x;
    exception when others then null;   -- un document abîmé n'empêche jamais le reste
    end;
  end if;
  if to_regclass('public.caisse_reservations') is not null then
    begin
      execute 'select coalesce(jsonb_object_agg(jour, n), ''{}'') from (select jour::date as jour, sum(couverts) as n from public.caisse_reservations where owner_id = $1 and jour::date between $2 and $3 and statut in (''prevue'', ''arrivee'') group by 1) x'
        into resa using o, greatest(p_debut, current_date), p_fin;
    exception when others then resa := '{}';
    end;
  end if;
  select coalesce(jsonb_object_agg(b.jour, jsonb_build_object('o', round(b.objectif, 2), 'cap', c.cap, 'v', b.ventes, 'ouvert', b.ouvert)), '{}') into obj
    from primes_trimestres t cross join lateral primes_base(t.id) b left join lateral primes_caps(t.id) c on c.jour = b.jour
    where t.owner_id = o and b.jour between p_debut and p_fin and t.debut between p_debut - 92 and p_fin;

  select jsonb_agg(jsonb_strip_nulls(jsonb_build_object('j', d.j,
      'v', coalesce(bri->d.j::text->'v', nullif(obj->d.j::text->'v', 'null'::jsonb), to_jsonb(cv.ventes)),
      's', case when bri ? d.j::text then 'brigade' when obj->d.j::text->>'v' is not null then 'primes' when cv.ventes is not null then 'copilote' end,
      'c', bri->d.j::text->'c', 'mat', mat->d.j::text, 'o', obj->d.j::text->'o', 'cap', obj->d.j::text->'cap', 'resa', resa->d.j::text,
      'ferme', case when d.ferie or (obj->d.j::text->>'ouvert') = 'false' or not coalesce(g.ouverts[extract(isodow from d.j)::int], true) then true end,
      'm', case when w.jour is not null then jsonb_build_object('t', w.tmax, 'p', w.pluie, 's', w.symbole) end)) order by d.j)
    into r from (select x::date as j, exists (select 1 from feries_annee f where f.owner_id = o and x::date = any (f.chomes)) as ferie from generate_series(p_debut, p_fin, interval '1 day') x) d
      left join copilote_ventes cv on cv.owner_id = o and cv.jour = d.j left join copilote_meteo w on w.owner_id = o and w.jour = d.j;

  if ht > 0 then tva := jsonb_build_object('taux', round(tv / ht * 100, 1), 'source', 'tes ventes des 90 derniers jours');
  else
    select jsonb_build_object('taux', a.tva, 'source', 'ton objectif de l''année') into tva from primes_annees a where a.owner_id = o order by a.debut desc limit 1;
    if tva is null then select jsonb_build_object('taux', x.tva_moyenne, 'source', 'Schedule › Réglages') into tva from reglages x where x.owner_id = o; end if;
  end if;
  return jsonb_build_object('tva', tva, 'reglages', case when g.owner_id is not null then to_jsonb(g) end, 'jours', r, 'achats', ach,
    'meteo', (select jsonb_build_object('attente', a.requete is not null, 'recu_le', a.recu_le, 'erreur', a.erreur) from copilote_meteo_appels a where a.owner_id = o));
end $$;

-- Météo d'une semaine, pour la grille du planning (gérant et responsables) : aucune donnée de l'établissement
create or replace function public.copilote_meteo_jours(p_debut date, p_fin date) returns jsonb
language sql stable security definer set search_path = public as $$
  select case when public.peut_gerer() then jsonb_build_object(
    'active', coalesce((select meteo from copilote_reglages where owner_id = public.mon_etablissement()), false),
    'jours', coalesce((select jsonb_object_agg(jour, jsonb_build_object('t', tmax, 'n', tmin, 'p', pluie, 's', symbole)) from copilote_meteo where owner_id = public.mon_etablissement() and jour between p_debut and p_fin), '{}')) end;
$$;

-- Quantités vendues par semaine et par produit (rapports du soir importés dans Brigade), pour proposer des objectifs de prime
create or replace function public.copilote_produits(p_debut date, p_fin date) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare o uuid := public.mon_etablissement(); r jsonb := '[]';
begin
  if o is null or not public.est_admin() then raise exception 'Réservé au gérant et aux administrateurs.'; end if;
  if p_debut is null or p_fin is null or p_fin < p_debut or p_fin - p_debut > 200 then raise exception 'Période incorrecte.'; end if;
  if to_regclass('public.brigade_docs') is null then return r; end if;
  begin
    with i as (
      select date_trunc('week', (d.data->>'d')::date)::date as s, trim(x->>'p') as p, max(x->>'c') as c,
        sum(case when jsonb_typeof(x->'q') = 'number' then (x->>'q')::numeric else 0 end) as q, sum(case when jsonb_typeof(x->'ht') = 'number' then (x->>'ht')::numeric else 0 end) as ht
      from brigade_docs d cross join lateral jsonb_array_elements(case when jsonb_typeof(d.data->'items') = 'array' then d.data->'items' else '[]'::jsonb end) x
      where d.owner_id = o and d.col = 'data/users/' || o || '/inventaire/ventesProd' and d.data->>'d' between p_debut::text and p_fin::text and coalesce(trim(x->>'p'), '') <> '' group by 1, 2
    ), t as (select p from i group by p order by sum(ht) desc limit 80)
    select coalesce(jsonb_agg(jsonb_build_object('s', s, 'p', p, 'c', c, 'q', q, 'ht', round(ht, 2))), '[]') into r from i join t using (p);
  exception when others then r := '[]';
  end;
  return r;
end $$;

revoke all on function public.copilote_meteo_jours(date, date), public.copilote_produits(date, date), public.copilote_meteo_demander(uuid), public.copilote_meteo_ranger(uuid, jsonb), public.copilote_meteo_traiter(uuid), public.copilote_meteo_activer(boolean), public.copilote_donnees(date, date) from public, anon, authenticated;
grant execute on function public.copilote_meteo_jours(date, date), public.copilote_produits(date, date), public.copilote_meteo_activer(boolean), public.copilote_donnees(date, date) to authenticated;

select 'Schedule v27 installée : Copilote' as resultat;
