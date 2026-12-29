#!/bin/bash
# Проверка работоспособности: службы, API, статика через Caddy, место на диске, свежесть копии.
set -uo pipefail
host=$HOME/gym-host
fail=0
say() { printf '%-28s %s\n' "$1" "$2"; }
for unit in gym-db gym-api gym-web; do
  state=$(systemctl --user is-active "$unit.service" 2>/dev/null || true)
  say "$unit" "$state"; [ "$state" = active ] || fail=1
done
health=$(curl -fsS -m 5 http://127.0.0.1:18443/api/health 2>/dev/null || true)
say "api /health" "${health:-нет ответа}"; echo "$health" | grep -q '"ok":true' || fail=1
code=$(curl -ksS -m 8 -o /dev/null -w '%{http_code}' --resolve gymforme.duckdns.org:8443:127.0.0.1 https://gymforme.duckdns.org:8443/ 2>/dev/null || true)
say "https /" "${code:-нет ответа}"; [ "$code" = 200 ] || fail=1
api=$(curl -ksS -m 8 -o /dev/null -w '%{http_code}' --resolve gymforme.duckdns.org:8443:127.0.0.1 https://gymforme.duckdns.org:8443/api/health 2>/dev/null || true)
say "https /api/health" "${api:-нет ответа}"; [ "$api" = 200 ] || fail=1
free=$(df --output=avail -BG "$host" | tail -1 | tr -dc 0-9)
say "свободно на диске" "${free} ГБ"; [ "$free" -ge 2 ] || fail=1
last=$(ls -1t "$host"/backups/gym-*.dump 2>/dev/null | head -1)
if [ -n "$last" ]; then age=$(( ($(date +%s) - $(stat -c %Y "$last")) / 3600 )); say "последняя копия" "$age ч назад"; [ "$age" -le 30 ] || fail=1; else say "последняя копия" "нет"; fail=1; fi
say "релиз" "$(cat "$host/current/RELEASE" 2>/dev/null || echo 'прежняя раскладка')"
exit $fail
