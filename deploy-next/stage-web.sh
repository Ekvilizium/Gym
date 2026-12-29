#!/bin/bash
# Статика стенда через отдельный Caddy на 127.0.0.1:18445 с теми же заголовками и кешированием, что в production
# (кроме TLS и HSTS). Нужен для замеров Lighthouse и дымовой проверки на настоящем стеке. Наружу не публикуется.
# Использование: stage-web.sh start <каталог сборки> | stop
set -euo pipefail
source "$HOME/gym-host/db/env"
src=$(cd "$(dirname "$0")/.." && pwd)
dir=$HOME/Gym-Next-stage
case "${1:-}" in
  start)
    "$0" stop >/dev/null 2>&1 || true
    site=$(cd "${2:?укажи каталог сборки}" && pwd)
    mkdir -p "$dir/logs"
    find "$site" -type f \( -name '*.js' -o -name '*.css' -o -name '*.html' -o -name '*.svg' -o -name '*.webmanifest' \) -size +1k ! -name '*.gz' -exec gzip -9 -k -f {} \;
    # Конфигурация получается из production-файла: меняются только адрес, TLS, корень, порт API и журнал.
    node -e '
      let c = require("fs").readFileSync(process.argv[1], "utf8")
      c = c.replace(/^\{[\s\S]*?\n\}\n/m, "{\n\tadmin off\n\tauto_https off\n}\n")
      c = c.replace("gymforme.duckdns.org {", "http://localhost:18445, http://127.0.0.1:18445 {\n\tbind 127.0.0.1")
      c = c.replace(/\ttls \{[\s\S]*?\n\t\}\n/, "")
      c = c.replace(/root \* .*/, "root * " + process.argv[2])
      c = c.replace(/\t\tStrict-Transport-Security.*\n/, "")
      c = c.replace("127.0.0.1:18443", "127.0.0.1:18444")
      c = c.replace(/\tlog \{[\s\S]*?\n\t\}\n/, "")
      require("fs").writeFileSync(process.argv[3], c)
    ' "$src/deploy-next/Caddyfile" "$site" "$dir/Caddyfile"
    "$HOME/gym-host/bin/caddy" validate --config "$dir/Caddyfile" --adapter caddyfile >/dev/null 2>"$dir/caddy-validate.log" || { cat "$dir/caddy-validate.log" | tail -5; exit 1; }
    XDG_DATA_HOME=$dir/caddy-data XDG_CONFIG_HOME=$dir/caddy-config nohup nice "$HOME/gym-host/bin/caddy" run --config "$dir/Caddyfile" --adapter caddyfile >"$dir/logs/caddy.log" 2>&1 &
    echo $! > "$dir/caddy.pid"
    sleep 1
    curl -fsS -m 3 -o /dev/null -w 'статика: %{http_code}\n' http://127.0.0.1:18445/
    curl -fsS -m 3 -o /dev/null -w 'api через прокси: %{http_code}\n' http://127.0.0.1:18445/api/health
    ;;
  stop)
    [ -f "$dir/caddy.pid" ] && kill "$(cat "$dir/caddy.pid")" 2>/dev/null || true
    rm -f "$dir/caddy.pid"; echo "статика стенда остановлена"
    ;;
  *) echo "использование: $0 start <каталог сборки> | stop"; exit 1 ;;
esac
