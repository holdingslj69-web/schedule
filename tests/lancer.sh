#!/bin/bash
# Tests de Schedule dans une base PostgreSQL LOCALE et jetable (jamais la base de production).
# Lancement : BASE_TEST=schedule_tests bash tests/lancer.sh   (GARDER=1 pour garder la base)
set -euo pipefail
ICI="$(cd "$(dirname "$0")" && pwd)"; RACINE="$(cd "$ICI/.." && pwd)"
BASE="${BASE_TEST:-schedule_tests}"
dropdb --if-exists "$BASE" >/dev/null 2>&1 || true; createdb "$BASE"
psql -X -q -v ON_ERROR_STOP=1 -d "$BASE" -f "$ICI/00_socle.sql" >/dev/null
for f in schema $(ls "$RACINE/supabase" | grep -E '^v[0-9]+\.sql$' | sed 's/\.sql//' | sort -V); do
  # pg_net et pg_cron sont imités par le socle
  sed -E 's/^create extension if not exists pg_(net|cron);//' "$RACINE/supabase/$f.sql" | psql -X -q -v ON_ERROR_STOP=1 -d "$BASE" >/dev/null 2>"/tmp/schedule-$f.err" \
    || { echo "ÉCHEC à l'installation de $f.sql :"; grep -m3 ERROR "/tmp/schedule-$f.err"; exit 1; }
done
echo "Scripts installés."
for t in "$ICI"/[1-9]*.sql; do
  [ -e "$t" ] || continue
  psql -X -v ON_ERROR_STOP=1 -d "$BASE" -f "$t" 2>&1 | sed -n 's/^.*NOTICE:  //p; /ÉCHEC\|ERROR/p'
  test "${PIPESTATUS[0]}" -eq 0
done
if command -v node >/dev/null; then node "$ICI/copilote.mjs"; TZ=Europe/Paris node "$ICI/cout.mjs"; node "$ICI/evenements.mjs"; node --experimental-strip-types --no-warnings "$ICI/abonnement-stripe.mjs"; fi
echo "=== TESTS SCHEDULE PASSÉS ==="
[ -n "${GARDER:-}" ] || dropdb "$BASE"
