#!/bin/bash
# Откат на предыдущий релиз новой версии: rollback.sh [id релиза]. Без аргумента — предпоследний.
# Базу не трогает: миграции только добавляют объекты. Возврат на версию 29 описан в docs/reengineering/ROLLBACK.md.
set -euo pipefail
host=$HOME/gym-host
current=$(basename "$(readlink -f "$host/current")")
id=${1:-$(ls -1t "$host/releases" | grep -vx "$current" | head -1)}
test -n "$id" -a -d "$host/releases/$id/site" || { echo "нет релиза для отката" >&2; exit 1; }
ln -sfn "$host/releases/$id" "$host/current.new" && mv -T "$host/current.new" "$host/current"
systemctl --user restart gym-api.service
sleep 2
"$host/releases/$id/health.sh"
echo "Откат выполнен: $current → $id"
