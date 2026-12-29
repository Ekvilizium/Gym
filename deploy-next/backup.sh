#!/bin/bash
# Резервная копия Gym: база (pg_dump -Fc, проверяется чтением) и фотографии (rsync с жёсткими ссылками).
# Хранится 14 суточных копий. Запуск: systemd-таймер gym-backup или вручную.
set -euo pipefail
umask 077
source "$HOME/gym-host/db/env"
root=$HOME/gym-host/backups
media=$HOME/gym-host/media
mkdir -p "$root/media"
free=$(df --output=avail -k "$root" | tail -1)
if [ "$free" -lt 1048576 ]; then echo "gym-backup: свободно меньше 1 ГБ, копия не создана" >&2; exit 1; fi
stamp=$(date +%F-%H%M%S)
file=$root/gym-$stamp.dump
pg_dump -Fc -f "$file.tmp" gym
pg_restore --list "$file.tmp" >/dev/null
mv "$file.tmp" "$file"
sha256sum "$file" > "$file.sha256"
if [ -d "$media" ]; then
  last=$(ls -1d "$root"/media/*/ 2>/dev/null | tail -1 || true)
  rsync -a --delete ${last:+--link-dest="$last"} "$media/" "$root/media/$stamp/"
fi
find "$root" -maxdepth 1 -name 'gym-*.dump*' -type f -mtime +14 -delete
find "$root/media" -mindepth 1 -maxdepth 1 -type d -mtime +14 -exec rm -rf {} +
echo "gym-backup: $file ($(du -h "$file" | cut -f1))"
