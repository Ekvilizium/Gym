#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
tmp=$(mktemp -d)
export PGHOST=$tmp PGDATABASE=gym_test GYM_DB_SOCKET=$tmp GYM_DB_NAME=gym_test GYM_API_PORT=18444
unset PGUSER PGPASSWORD
cleanup() {
  if [[ -n "${api_pid:-}" ]]; then kill "$api_pid" 2>/dev/null || true; fi
  pg_ctl -D "$tmp/data" -m fast stop >/dev/null || true
  rm -rf "$tmp"
}
trap cleanup EXIT
initdb -D "$tmp/data" --auth-local=trust --auth-host=reject --locale=C.UTF-8 >/dev/null
pg_ctl -D "$tmp/data" -l "$tmp/log" -o "-k $tmp -c listen_addresses='' -c jit=off" start
createdb gym_test
psql -v ON_ERROR_STOP=1 -f deploy/db/base.sql -f supabase/migrations/202612120001_gym_google_sync.sql
node api/server.mjs &
api_pid=$!
for i in {1..30}; do
  if curl -sf http://127.0.0.1:18444/api/me -H 'x-gym: 1' -H 'content-type: application/json' -d '{}' >/dev/null; then break; fi
  sleep .25
done
kill -0 "$api_pid"
npm test --prefix api
