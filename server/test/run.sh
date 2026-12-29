#!/bin/bash
# Интеграционные тесты на временном кластере PostgreSQL. Production-кластер не затрагивается.
# Сценарий: исходная схема → данные старого формата → мигратор → тесты API.
set -euo pipefail
cd "$(dirname "$0")/../.."
tmp=$(mktemp -d /tmp/gym-test.XXXXXX)
export PGHOST=$tmp PGDATABASE=gym_test GYM_DB_SOCKET=$tmp GYM_DB_NAME=gym_test
unset PGUSER PGPASSWORD
cleanup() { pg_ctl -D "$tmp/data" -m fast -w stop >/dev/null 2>&1 || true; rm -rf "$tmp"; }
trap cleanup EXIT
initdb -D "$tmp/data" --auth-local=trust --auth-host=reject --locale=C.UTF-8 --no-sync >/dev/null
pg_ctl -D "$tmp/data" -l "$tmp/log" -w -o "-k $tmp -c listen_addresses='' -c jit=off -c fsync=off -c shared_buffers=16MB" start >/dev/null
createdb gym_test
# База «как в production до обновления» с одним пользователем и его дневником старого формата.
psql -q -v ON_ERROR_STOP=1 -f deploy/db/base.sql -f deploy/db/diary.sql >/dev/null
psql -q -v ON_ERROR_STOP=1 <<'SQL'
insert into auth.users (id, google_sub, email) values ('11111111-1111-4111-8111-111111111111', 'legacy-fixture', 'legacy@example.com');
insert into public.gym_account_records (owner_id, record_key, revision, payload) values
 ('11111111-1111-4111-8111-111111111111', '@settings', 3, '{"active":"base","rest":90,"plans":[]}'),
 ('11111111-1111-4111-8111-111111111111', '2026-12-11|base|d0', 1, '{"date":"2026-12-11","plan":"base","day":"d0","name":"Вторник","finished":true,"ex":[]}');
SQL
cd server
node --test --test-concurrency=1 --test-reporter=spec test/*.test.ts
