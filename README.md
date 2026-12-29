# Gym для Ubuntu

[Открыть дневник](https://gymforme.duckdns.org/)

Ветка `main` содержит серверную версию Gym. Интерфейс на React и TypeScript обращается к Fastify по адресу `/api/`. Google Identity Services подтверждает личность. Дневники и сессии хранятся в PostgreSQL 16. Caddy обслуживает сайт и передаёт запросы API на локальный порт 18443.

## Сборка и проверка

Нужны Node.js 22, npm, Git и curl. Запускайте из корня репозитория.

```bash
npm ci
npm ci --prefix api
./deploy/build
```

Сценарий выполняет тесты и собирает статические файлы в `site/`. Модель [Écorché](https://github.com/Charleeh/ecorche/tree/320805e06aee51e2e6f6b22533eb2a59d43f2d4d) включена в репозиторий вместе с [атрибуцией и лицензией CC BY-SA 4.0](models/ATTRIBUTION.md). При сборке проверяется Git-хеш модели. Для входа нужен API на том же домене.

Для проверки серверной части добавьте программы PostgreSQL 16 в PATH и запустите от обычного пользователя `./tests/local-api.sh`. Сценарий создаёт временный кластер, проверяет изоляцию пользователей и синхронизацию через отдельный API на порту 18444 и удаляет тестовый кластер. Для проверки экрана входа выполните `npx playwright install webkit` и `npm run test:webkit`.

Полный цикл локальных проверок запускает `./deploy/verify`. Для браузерного теста можно задать путь к Chromium в `GYM_CHROMIUM` вместо установки WebKit. После установки зависимостей сборка и тесты выполняются на Ubuntu без обращения к GitHub. Публикация коммита не обновляет сайт автоматически.

## Настройка сервера

1. В отдельном кластере PostgreSQL создайте пустую БД `gym`. Только при первой установке выполните от администратора кластера следующую команду.

   ```bash
   psql -d gym -v ON_ERROR_STOP=1 -f deploy/db/base.sql -f deploy/db/diary.sql
   ```

   Первая схема создаёт роли и таблицы авторизации. Вторая добавляет функции синхронизации и правила доступа. Для работы с ними достаточно локального PostgreSQL.
2. API по умолчанию подключается через Unix-сокет в `$HOME/gym-host/db` под ролью `gymapi`. Укажите этот каталог в `unix_socket_directories`, отключите TCP через `listen_addresses=''`. Для peer-аутентификации добавьте в начало pg_hba.conf строку `local gym gymapi peer map=gym`, а в pg_ident.conf — `gym USER gymapi`, заменив USER системным именем владельца службы. Перезагрузите конфигурацию PostgreSQL.
3. В Google Cloud добавьте HTTPS-адрес своего сайта в Authorized JavaScript origins веб-клиента. Скопируйте `.env.example` в `api/google.env` и укажите публичный Client ID. Для запуска из корня используйте `node --env-file=api/google.env api/server.mjs`.
4. В `deploy/Caddyfile` замените домен и путь к статическим файлам. Входящий TCP 443 должен вести на порт Caddy 8443 для проверки TLS-ALPN. Публикуйте только содержимое `site/`.
5. В `deploy/systemd/` находятся образцы служб. Они предполагают каталоги `~/gym-host/{api,site,db,bin,backups}` и локальные бинарные файлы. Перед установкой адаптируйте пути к Node.js, PostgreSQL и Caddy. Для ежедневного резервирования разместите `deploy/db/{env,backup}` в каталоге `~/gym-host/db/` и включите таймер gym-backup.timer. Дампы содержат приватные данные.
