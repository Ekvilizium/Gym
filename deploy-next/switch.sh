#!/bin/bash
# Переключение production на собранный релиз. Порядок:
#   1) резервная копия базы и её проверка; 2) миграции (каждая в своей транзакции);
#   3) перезапуск API на новом релизе и проверка /api/health; 4) переключение статики.
# При сбое после шага 2 возвращается прежний релиз (миграции аддитивны и прежнему API не мешают).
# Использование: switch.sh <id релиза>
set -euo pipefail
source "$HOME/gym-host/db/env"
host=$HOME/gym-host
id=${1:?укажи id релиза из ~/gym-host/releases}
dest=$host/releases/$id
test -d "$dest/site" -a -d "$dest/server" || { echo "нет релиза $dest" >&2; exit 1; }
previous=$(readlink "$host/current" 2>/dev/null || true)
mkdir -p "$host/media" "$host/logs" "$host/bin"
chmod 700 "$host/media"

echo "== резервная копия"
install -m 700 "$dest/backup.sh" "$host/bin/gym-backup"
"$host/bin/gym-backup"

echo "== миграции"
(cd "$dest/server" && node --disable-warning=ExperimentalWarning src/migrate.ts)

echo "== переключение"
ln -sfn "$dest" "$host/current.new" && mv -T "$host/current.new" "$host/current"
systemctl --user restart gym-api.service
ok=0
for _ in $(seq 1 20); do
  if curl -fsS -m 3 http://127.0.0.1:18443/api/health | grep -q '"ok":true'; then ok=1; break; fi
  sleep 1
done
if [ "$ok" != 1 ]; then
  echo "API не отвечает — возвращаю прежний релиз" >&2
  if [ -n "$previous" ]; then ln -sfn "$previous" "$host/current.new" && mv -T "$host/current.new" "$host/current"; systemctl --user restart gym-api.service; fi
  exit 1
fi
systemctl --user reload gym-web.service 2>/dev/null || systemctl --user restart gym-web.service
"$dest/health.sh"
# Храним пять последних релизов.
ls -1dt "$host"/releases/*/ | tail -n +6 | while read -r old; do [ "$(readlink -f "$host/current")" = "$(readlink -f "$old")" ] || rm -rf "$old"; done
echo "Готово: production на релизе $id (прежний: ${previous:-нет})"
