#!/bin/bash
# Репетиция миграции на копии production: дамп восстанавливается во ВРЕМЕННЫЙ кластер, к нему применяются миграции,
# сверяются данные, проверяется, что API версии 29 по-прежнему работает с этой базой. Production не затрагивается.
# Использование: rehearse-migration.sh [каталог с gym.dump и globals.sql]   (по умолчанию — свежий pg_dump production)
set -euo pipefail
source "$HOME/gym-host/db/env"
prod_host=$PGHOST
src=$(cd "$(dirname "$0")/.." && pwd)
tmp=$(mktemp -d /tmp/gym-rehearse.XXXXXX)
cleanup() { pg_ctl -D "$tmp/data" -m fast -w stop >/dev/null 2>&1 || true; rm -rf "$tmp"; }
trap cleanup EXIT
if [ -n "${1:-}" ]; then cp "$1/gym.dump" "$1/globals.sql" "$tmp/"; echo "источник: $1"
else pg_dump -Fc -f "$tmp/gym.dump" gym; pg_dumpall --globals-only -f "$tmp/globals.sql"; echo "источник: свежий дамп production (только чтение)"; fi

export PGHOST=$tmp PGDATABASE=gym
unset PGUSER PGPASSWORD
initdb -D "$tmp/data" --auth-local=trust --auth-host=reject --locale=C.UTF-8 --no-sync >/dev/null
pg_ctl -D "$tmp/data" -l "$tmp/log" -w -o "-k $tmp -c listen_addresses='' -c fsync=off -c shared_buffers=16MB" start >/dev/null
psql -q -d postgres -v ON_ERROR_STOP=0 -f "$tmp/globals.sql" >/dev/null 2>&1 || true     # роль ekvi уже существует — это не ошибка
createdb gym
pg_restore -d gym --no-owner --role="$(whoami)" "$tmp/gym.dump" 2>"$tmp/restore.err" || { grep -v 'already exists' "$tmp/restore.err" | head -5; }

count() { psql -Atc "$1"; }
before="users=$(count 'select count(*) from auth.users') sessions=$(count 'select count(*) from auth.sessions') records=$(count 'select count(*) from public.gym_account_records') mutations=$(count 'select count(*) from public.gym_account_mutations')"
ids_before=$(count "select md5(string_agg(id::text || google_sub || email, ',' order by id)) from auth.users")
echo "до миграции:    $before"

cd "$src/server"
GYM_DB_SOCKET=$tmp GYM_DB_NAME=gym node --disable-warning=ExperimentalWarning src/migrate.ts
after="users=$(count 'select count(*) from auth.users') sessions=$(count 'select count(*) from auth.sessions') records=$(count 'select count(*) from public.gym_account_records') mutations=$(count 'select count(*) from public.gym_account_mutations')"
ids_after=$(count "select md5(string_agg(id::text || google_sub || email, ',' order by id)) from auth.users")
echo "после миграции: $after"
[ "$before" = "$after" ] || { echo "ОШИБКА: данные версии 29 изменились"; exit 1; }
[ "$ids_before" = "$ids_after" ] || { echo "ОШИБКА: идентификаторы пользователей изменились"; exit 1; }
echo "идентификаторы пользователей: без изменений"
echo "новые таблицы:  app.records=$(count 'select count(*) from app.records') app.media=$(count 'select count(*) from app.media')"
copied=$(count "select count(*) from app.records where data ? 'legacyKey'")
[ "$copied" = "$(count 'select count(*) from public.gym_account_records')" ] || { echo "ОШИБКА: скопированы не все записи v29 ($copied)"; exit 1; }
echo "записи v29 скопированы в ленту: $copied"

echo "повторный запуск мигратора:"
GYM_DB_SOCKET=$tmp GYM_DB_NAME=gym node --disable-warning=ExperimentalWarning src/migrate.ts
GYM_DB_SOCKET=$tmp GYM_DB_NAME=gym node --disable-warning=ExperimentalWarning src/migrate.ts --status

# API версии 29 на мигрированной базе: его функции должны работать как раньше (это основа отката).
owner=$(count 'select id from auth.users order by id limit 1')
if [ -n "$owner" ]; then
  psql -q -v ON_ERROR_STOP=1 <<SQL >/dev/null
set role gymapi;
select set_config('gym.owner', '$owner', false);
select public.gym_read_account();
SQL
  echo "функция версии 29 gym_read_account() от имени gymapi: работает"
fi
rls=$(count "select count(*) from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'app' and c.relkind = 'r' and c.relrowsecurity and c.relforcerowsecurity")
echo "таблиц app с принудительной RLS: $rls"
echo "production-кластер ($prod_host) не изменялся. РЕПЕТИЦИЯ УСПЕШНА"
