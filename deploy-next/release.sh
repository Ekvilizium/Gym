#!/bin/bash
# Сборка релиза из исходников в ~/gym-host/releases/<id>. Ничего не переключает и не трогает базу.
# Использование: deploy-next/release.sh [каталог исходников]   (по умолчанию — каталог репозитория)
# GYM_RELEASES=<каталог> — собрать в другое место (репетиция выпуска на стенде, production-каталог не затрагивается).
set -euo pipefail
source "$HOME/gym-host/db/env"
src=$(cd "${1:-$(dirname "$0")/..}" && pwd)
version=$(node -p "require('$src/web/package.json').version")
id=$version-$(date +%Y%m%d%H%M)
dest=${GYM_RELEASES:-$HOME/gym-host/releases}/$id
mkdir -p "$dest"
echo "== тесты сервера (временный кластер PostgreSQL)"
(cd "$src/server" && npm ci --no-audit --no-fund >/dev/null && npx tsc --noEmit && bash test/run.sh)
echo "== тесты и сборка клиента"
(cd "$src/web" && npm ci --no-audit --no-fund >/dev/null && npx tsc --noEmit && npx vitest run && GYM_VERSION=$version GYM_BUILD=${id#*-} nice npx vite build)
echo "== раскладка релиза $id"
cp -r "$src/web/dist" "$dest/site"
# Статика сжимается заранее, чтобы Caddy не тратил процессор на каждый запрос.
find "$dest/site" -type f \( -name '*.js' -o -name '*.css' -o -name '*.html' -o -name '*.svg' -o -name '*.json' -o -name '*.webmanifest' \) -size +1k -exec gzip -9 -k {} \;
mkdir -p "$dest/server" "$dest/db"
cp -r "$src/server/src" "$src/server/package.json" "$src/server/package-lock.json" "$dest/server/"
(cd "$dest/server" && npm ci --omit=dev --no-audit --no-fund >/dev/null)
cp -r "$src/db/migrations" "$dest/db/"
cp "$src"/deploy-next/*.sh "$dest/"
printf 'GYM_VERSION=%s\n' "$id" > "$dest/release.env"
echo "$id" > "$dest/RELEASE"
echo "Готово: $dest"
echo "Переключение: $dest/switch.sh $id"
