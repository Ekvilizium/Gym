#!/bin/bash
# Стенд на сервере: отдельный временный кластер PostgreSQL и API на 127.0.0.1:18444 с тестовой проверкой входа.
# Наружу не публикуется (только localhost; с рабочей машины — через SSH-туннель). Production не затрагивается.
# Использование: stage.sh start | stop | status
set -euo pipefail
source "$HOME/gym-host/db/env"
src=$(cd "$(dirname "$0")/.." && pwd)
dir=$HOME/Gym-Next-stage
port=18444
case "${1:-status}" in
  start)
    "$0" stop >/dev/null 2>&1 || true
    mkdir -p "$dir/media"; chmod 700 "$dir"
    export PGHOST=$dir PGDATABASE=gym_stage
    unset PGUSER PGPASSWORD
    if [ ! -d "$dir/data" ]; then
      initdb -D "$dir/data" --auth-local=trust --auth-host=reject --locale=C.UTF-8 >/dev/null
      pg_ctl -D "$dir/data" -l "$dir/pg.log" -w -o "-k $dir -c listen_addresses='' -c shared_buffers=24MB -c max_connections=12" start >/dev/null
      createdb gym_stage
      psql -q -v ON_ERROR_STOP=1 -f "$src/deploy/db/base.sql" -f "$src/deploy/db/diary.sql" >/dev/null 2>&1 || psql -q -v ON_ERROR_STOP=1 -f "$src/db/migrations/0001_baseline.sql" >/dev/null
    else
      pg_ctl -D "$dir/data" -l "$dir/pg.log" -w -o "-k $dir -c listen_addresses='' -c shared_buffers=24MB -c max_connections=12" start >/dev/null
    fi
    (cd "$src/server" && [ -d node_modules ] || npm ci --no-audit --no-fund >/dev/null)
    (cd "$src/server" && GYM_DB_SOCKET=$dir GYM_DB_NAME=gym_stage node --disable-warning=ExperimentalWarning src/migrate.ts)
    cd "$src/server"
    GYM_DB_SOCKET=$dir GYM_DB_NAME=gym_stage GYM_API_PORT=$port GYM_MEDIA_DIR=$dir/media GYM_TEST_VERIFIER=1 GYM_VERSION=stage NODE_ENV=test \
      nohup nice node --disable-warning=ExperimentalWarning src/index.ts >"$dir/api.log" 2>&1 &
    echo $! > "$dir/api.pid"
    for _ in $(seq 1 20); do curl -fsS -m 2 "http://127.0.0.1:$port/api/health" >/dev/null 2>&1 && break; sleep 0.5; done
    curl -fsS -m 2 "http://127.0.0.1:$port/api/health"; echo
    ;;
  stop)
    [ -f "$dir/api.pid" ] && kill "$(cat "$dir/api.pid")" 2>/dev/null || true
    rm -f "$dir/api.pid"
    [ -d "$dir/data" ] && pg_ctl -D "$dir/data" -m fast -w stop >/dev/null 2>&1 || true
    echo "стенд остановлен"
    ;;
  status)
    if [ -f "$dir/api.pid" ] && kill -0 "$(cat "$dir/api.pid")" 2>/dev/null; then
      echo "API: pid $(cat "$dir/api.pid"), память $(ps -o rss= -p "$(cat "$dir/api.pid")" | awk '{printf "%.0f МБ", $1/1024}')"
      curl -fsS -m 2 "http://127.0.0.1:$port/api/health"; echo
    else echo "стенд не запущен"; fi
    ;;
esac
