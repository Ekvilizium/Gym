# Развёртывание Gym Next

Сервер: Ubuntu 24.04, пользователь `ekvi`, всё работает от него через `systemd --user` (linger включён). sudo и Docker не нужны.
Соседние проекты на этом сервере не затрагиваются: Gym использует только `~/gym-host`, порт 8443 и локальный 18443.

## Раскладка

```
~/gym-host/
  current → releases/<id>          активный релиз (символическая ссылка)
  releases/<id>/site               статика (Caddy)
  releases/<id>/server             API (Node, исходники TypeScript + node_modules)
  releases/<id>/db/migrations      миграции этого релиза
  releases/<id>/*.sh               switch / rollback / health / backup
  media/                           фотографии пользователей (права 700)
  backups/                         копии базы и фото, 14 суток
  logs/                            журнал доступа Caddy (ротация 5 × 10 МБ)
  api/google.env                   GOOGLE_CLIENT_ID (права 600, вне репозитория)
  api/push.env                     ключи уведомлений GYM_VAPID_PUBLIC / GYM_VAPID_PRIVATE (права 600, вне репозитория)
  db/                              кластер PostgreSQL 16 (только unix-сокет)
```

## Службы

| Служба | Что | Порт |
|---|---|---|
| `gym-db` | PostgreSQL 16 | нет (unix-сокет `~/gym-host/db`) |
| `gym-api` | Fastify | 127.0.0.1:18443 |
| `gym-web` | Caddy | 8443 (роутер пробрасывает 443) |
| `gym-backup.timer` | копия базы и фото, 04:00 | — |
| `gym-port.timer` | проброс порта (UPnP), как раньше | — |

API ограничен 300 МБ памяти (`MemoryMax`), файловая система для него только для чтения, кроме `media/`.

## Выпуск релиза

```bash
# 1. Исходники на сервер (с рабочей машины; node_modules и .git не передаются)
tools/push-staging.sh

# 2. Сборка релиза: тесты сервера на временном кластере, тесты и сборка клиента
~/Gym-Next/deploy-next/release.sh          # → ~/gym-host/releases/<id>

# 3. Переключение: копия базы → миграции → API → проверка → статика
~/gym-host/releases/<id>/switch.sh <id>
```

`switch.sh` сам возвращает прежний релиз, если API не ответил на `/api/health` за 20 секунд.

### Первое переключение с версии 29

Разовые шаги (до `switch.sh`):

```bash
cp ~/gym-host/Caddyfile ~/gym-host/Caddyfile.v29
cp ~/.config/systemd/user/gym-api.service ~/gym-host/gym-api.service.v29
cp ~/Gym-Next/deploy-next/Caddyfile ~/gym-host/Caddyfile
~/gym-host/bin/caddy validate --config ~/gym-host/Caddyfile
cp ~/Gym-Next/deploy-next/systemd/gym-api.service ~/Gym-Next/deploy-next/systemd/gym-backup.* ~/.config/systemd/user/
systemctl --user daemon-reload
```

Прежние `~/gym-host/site` и `~/gym-host/api` остаются на месте — это точка возврата (см. [ROLLBACK.md](ROLLBACK.md)).

## Переменные окружения API

| Переменная | Значение | Где |
|---|---|---|
| `GOOGLE_CLIENT_ID` | идентификатор клиента Google | `~/gym-host/api/google.env` |
| `GYM_VERSION` | id релиза | `release.env` (создаётся сборкой) |
| `GYM_MEDIA_DIR` | `~/gym-host/media` | unit |
| `GYM_MEDIA_QUOTA_MB` | квота фото на аккаунт, по умолчанию 500 | необязательно |
| `GYM_VAPID_PUBLIC`, `GYM_VAPID_PRIVATE` | ключи Web Push; без них уведомления об отдыхе отключены | `~/gym-host/api/push.env` |
| `NODE_ENV` | `production` | unit |

Секретов в репозитории и в документации нет.

## Google-вход

В консоли Google для клиента должен быть разрешён источник `https://gymforme.duckdns.org`. Новая версия использует тот же
клиент и тот же способ (Google Identity Services, ID-токен), поэтому менять настройки не нужно.

## Проверка состояния

```bash
~/gym-host/current/health.sh      # службы, API, HTTPS, диск, свежесть копии; код возврата ≠ 0 при проблеме
journalctl --user -u gym-api -n 100
```

## Резервные копии

- Ежедневно в 04:00: `pg_dump -Fc` (проверяется чтением архива, рядом кладётся SHA-256) и снимок `media/`
  (rsync с жёсткими ссылками — неизменившиеся фото не занимают место повторно). Хранение 14 суток.
- Копия не создаётся, если свободно меньше 1 ГБ, — служба завершается с ошибкой и это видно в `health.sh`.
- **Ограничение**: копии лежат на том же диске, что и база. От поломки диска они не защищают — нужна выгрузка на другой
  носитель (решение за владельцем сервера; см. PROGRESS.md, «Открытые вопросы»).

### Восстановление

```bash
source ~/gym-host/db/env
systemctl --user stop gym-api
createdb gym_restore && pg_restore -d gym_restore ~/gym-host/backups/gym-<дата>.dump   # сначала в отдельную базу
psql -d gym_restore -c 'select count(*) from auth.users; select count(*) from app.records'
# после проверки: переименовать базы (alter database … rename) и вернуть фото
rsync -a ~/gym-host/backups/media/<дата>/ ~/gym-host/media/
systemctl --user start gym-api
```

После восстановления из копии клиенты сами дошлют то, что было записано позже копии («Полная сверка с сервером»).
