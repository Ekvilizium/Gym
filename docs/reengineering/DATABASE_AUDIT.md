# DATABASE_AUDIT — Gym 29.0.0 (commit 11977cf)

Источники: `deploy/db/base.sql`, `deploy/db/diary.sql`, `api/server.mjs`, `tests/cloud-rls.sql`, `api/test.mjs`, `deploy/db/backup`; серверные факты — от координатора (PostgreSQL 16.16, отдельный кластер, только unix-сокет, peer auth, `max_connections 24`; в production `auth.users` = 1, `auth.sessions` = 1, `gym_account_records` = 0, `gym_account_mutations` = 0).

## 1. Схема

### Роли (`base.sql`)
- `anon`, `authenticated` — групповые роли без входа (наследие Supabase).
- `gymapi` — `LOGIN IN ROLE authenticated`, `statement_timeout = 10s`; под ней работает API.
- Владелец объектов — роль, выполнившая скрипты (на сервере `ekvi`, superuser).

### `auth.users`
| Колонка | Тип | Ограничения |
|---|---|---|
| id | uuid | PK, `gen_random_uuid()` |
| google_sub | text | UNIQUE NOT NULL |
| email | text | NOT NULL (обновляется при каждом входе) |
| release | int | NOT NULL DEFAULT 0 — номер последней просмотренной сборки релиз-нот |
| created_at | timestamptz | NOT NULL DEFAULT now() |

Права `gymapi`: `SELECT, INSERT, UPDATE(release, email)`. DELETE нет — удалить аккаунт через API невозможно.

### `auth.sessions`
| Колонка | Тип | Ограничения |
|---|---|---|
| token | text | PK — SHA-256 (hex) от токена cookie |
| owner | uuid | FK → `auth.users` ON DELETE CASCADE; **NOT NULL отсутствует** |
| expires | timestamptz | NOT NULL DEFAULT now() + 30 days |

Права `gymapi`: `SELECT, INSERT, DELETE`. Индекса по `owner`/`expires` нет (при текущих объёмах не важно).

### `public.gym_account_records`
| Колонка | Тип | Ограничения |
|---|---|---|
| owner_id | uuid | NOT NULL, FK → `auth.users(id)` ON DELETE CASCADE |
| record_key | text | NOT NULL; `@settings` или `YYYY-MM-DD\|plan\|day` (проверяется функцией, не CHECK) |
| revision | bigint | NOT NULL, CHECK > 0 |
| payload | jsonb | NULL (надгробие) или объект (CHECK `jsonb_typeof = 'object'`) |
| updated_at | timestamptz | NOT NULL DEFAULT now() |
| PK | (owner_id, record_key) | |

### `public.gym_account_mutations`
`(owner_id uuid FK CASCADE, mutation_id uuid)`, PK по обоим. Журнал применённых патчей для идемпотентности. **Нет метки времени и очистки — растёт бесконечно** (одна строка на каждую правку, включая каждый введённый символ в журнале подходов).

### `auth.uid()`
`select nullif(current_setting('gym.owner', true), '')::uuid` — владелец берётся из GUC, который API выставляет в транзакции (`set_config('gym.owner', id, true)`).

## 2. RLS и права

- RLS включён (не FORCE) на обеих таблицах. Единственная политика: `"read own Gym records"` — `FOR SELECT TO authenticated USING ((select auth.uid()) = owner_id)` на `gym_account_records`.
- Табличные права: всё отозвано у `public/anon/authenticated`, выдан только `SELECT` на `gym_account_records` для `authenticated`. На `gym_account_mutations` прав нет ни у кого, кроме владельца.
- Запись — только через `gym_apply_account_patch` (`SECURITY DEFINER`, `search_path = ''`), чтение — через `gym_read_account` (`SECURITY INVOKER`, под RLS). EXECUTE выдан только `authenticated`.
- Модель доверия: `gymapi` может выставить любой `gym.owner`, поэтому изоляция пользователей фактически обеспечивается кодом API (сверка `body.account` с сессией), а RLS — страховка от ошибок в запросах, но не от компрометации API-процесса.
- `tests/cloud-rls.sql` проверяет: повтор мутации, конфликт без частичного применения, запрет прямого `UPDATE`, изоляцию A/B, независимость ключей идемпотентности между аккаунтами, запрет `progressPhotos`, надгробие с ревизией, отказ анониму.

## 3. Функции

### `gym_read_account() → jsonb`
Возвращает `{record_key: {revision, value}}` по **всем** записям владельца, включая надгробия. Нет параметра «с ревизии/времени», нет пагинации. Без владельца — `42501`.

### `gym_apply_account_patch(p_mutation_id uuid, p_records jsonb) → jsonb`
1. Проверки: владелец есть; `p_records` — непустой массив; ключи уникальны (`22023`).
2. `pg_advisory_xact_lock(hashtextextended(owner::text, 0))` — сериализация всех записей одного аккаунта.
3. Если `(owner, mutation_id)` уже есть → `{"status":"applied"}` (идемпотентный повтор).
4. Валидация каждой записи: объект; ключ ≤ 512 символов, `@settings` или regex `^[0-9]{4}-[0-9]{2}-[0-9]{2}[|][^|]+[|][^|]+$`; `revision` — неотрицательное целое; `value` — объект или null; `value` не содержит ключ `progressPhotos`; `@settings` — обязательно объект без ключа `sessions`; для тренировки `value.date` = дата из ключа.
5. Сравнение `coalesce(текущая ревизия, 0)` с ожидаемой по каждой записи; несовпавшие ключи собираются в `conflicts`.
6. Конфликты есть → `{"status":"conflict","keys":[…]}`, ничего не пишется.
7. Иначе upsert: `revision = expected + 1`, `payload = nullif(value, 'null')`, `updated_at = now()`; вставка мутации; `{"status":"applied"}`.

Что **не** проверяется: содержимое payload (любая вложенная структура), валидность даты в ключе (regex пропустит `2026-99-99`), размер записи (ограничен только `bodyLimit` 8 МБ API), число записей на аккаунт.

## 4. Идемпотентность, ревизии, транзакции

- API: `begin` → `set_config('gym.owner')` → вызов функции → `commit` (одно соединение из пула `max: 8` при `max_connections 24` — на сервере общие лимиты с другими проектами не пересекаются, кластер отдельный).
- Ревизия — счётчик на запись; истории версий нет (предыдущее значение теряется при каждом upsert, восстановить «как было вчера» можно только из pg_dump).
- Удаление — надгробие (`payload NULL`, ревизия растёт); физически записи не удаляются никогда.
- `updated_at` клиенту не отдаётся и нигде не используется.

## 5. Сессии

- Время жизни: 30 дней от входа, **без скользящего продления**; cookie `Max-Age=2592000`.
- Просроченные сессии удаляются только как побочный эффект чьего-либо входа (`delete … where expires<=now() or token=$1`).
- `logout` удаляет только текущую сессию; «выйти везде» и список устройств отсутствуют.
- `/api/release` принимает `body.release` без проверки типа (нечисло → 500).

## 6. Резервное копирование (`deploy/db/backup`, `gym-backup.timer`)

- Ежедневно 04:00 (`Persistent=true`): `pg_dump -Fc gym` → `gym-YYYY-MM-DD-HHMMSS.dump` в `~/gym-host/backups` (`umask 077`), проверка `pg_restore --list`, удаление файлов старше 14 дней.
- Тот же диск, без выгрузки на другой хост, без шифрования, без WAL-архивации (RPO до 24 ч), без автоматической проверки реального восстановления и без оповещения о сбое таймера.
- Роли (`gymapi`, `anon`, `authenticated`) в дамп БД не входят — при восстановлении на чистый кластер их нужно создать (`base.sql` создаёт их вместе с таблицами, поэтому порядок восстановления надо документировать).

## 7. Миграции

Системы миграций нет: `base.sql` выполняется один раз («только при первой установке», не идемпотентен), `diary.sql` идемпотентен (`if not exists`, `create or replace`, `drop policy if exists`). Версия схемы нигде не хранится.

## 8. JSON-модель дневника (v3)

Получена из фактического использования в коде. `?` — необязательное поле. Числа весов/повторов в живых данных часто строки (значение `<input>`), валидатор импорта приводит их к числам.

```ts
type DateStr = string;            // 'YYYY-MM-DD', локальная дата устройства
type SessionKey = `${DateStr}|${string /*planId*/}|${string /*dayId*/}`;

type Diary = {
  version: 3;
  revision?: number;              // локальный счётчик записи; на сервер не уходит, из экспорта вырезается при импорте
  active: string;                 // id активной программы ('base' по умолчанию)
  plans: Plan[];
  rest: number;                   // общий отдых, сек (UI 10–300, дефолт 90)
  sessions: Record<SessionKey, Session>;
  body: { date: DateStr; w: number }[];              // вес тела; пишется из «Замеров»
  measurements?: Measurement[];
  profile?: { name?: string; goal?: string; height?: number|''; weight?: number|'' }; // height/weight — только legacy
  food?: Food[];
  water?: Record<DateStr, number>;                   // мл за день
  nutritionGoals?: { k?: number; p?: number; f?: number; c?: number }; // UI нет (legacy)
  theme?: 'dark' | 'light';
  accent?: 'lime' | 'blue' | 'orange';               // UI нет
  training?: Training;
  progressPhotos?: { id: string; date: DateStr; data: string /*data:image/...;base64*/ }[]; // только legacy; сервер отвергает
};

type Plan = { id: string; name: string; days: Day[]; revision?: number /*номер версии, с 1*/ };
type Day  = { id: string; name: string; focus?: string; weekday?: number /*0=Вс…6=Сб, -1=без привязки; иначе по началу name*/; ex: Move[] };

type Mode = 'strength' | 'body' | 'cardio' | 'time' | 'interval';
type Move = {
  id: string;                     // в базовой программе 'e0'…, иначе uuid; может отсутствовать в старых данных
  name: string;                   // по нему вычисляется идентичность упражнения
  sets: number;                   // 1..30 (в тренировке = число строк, включая разминку)
  reps: string;                   // '8–12', '6–8'; цель = последнее число
  mode?: Mode;                    // иначе из каталога/по названию
  seconds?: number;               // цель для time/cardio (дефолт 30 / 1200)
  superset?: string;              // uuid группы (ровно пара); задаётся только в тренировке
  svg?: string;                   // legacy-пиктограмма базовой программы; копируется в каждую тренировку, в React не рисуется
  note?: string;                  // заметка (в тренировке)
  // Prescription:
  priority?: number;              // 0..5, для сокращения
  required?: boolean;             // не выкидывать при сокращении
  target?: number;                // целевой вес, кг
  reserve?: number;               // минимальный RIR для повышения веса
  rest?: number;                  // отдых после подхода, сек
  warmups?: number;               // 0..10 разминочных подходов
  alternate?: string;             // предпочтительная замена (название)
  strategy?: 'weight' | 'reps' | 'manual';
  step?: number;                  // шаг веса, кг
  movementId?: string;            // identity(name) на момент создания; при чтении не используется
};

type Session = {
  date: DateStr;                  // обязано совпадать с датой в ключе
  plan: string;                   // id программы | 'solo'
  day: string;                    // id дня программы | 'run-<uuid>' (отдельный запуск)
  name: string;                   // название дня на момент старта | 'Свободная тренировка'
  source?: string;                // id дня программы для 'run-*' | 'free'
  finished: boolean;
  startedAt?: number;             // epoch ms первого выполненного подхода
  endedAt?: number;               // epoch ms завершения
  updatedAt?: number;             // только в валидаторе (legacy)
  originalDate?: DateStr;         // исходная дата при переносе черновика
  note?: string;                  // только в валидаторе, UI нет
  gym?: string;                   // название зала на момент старта
  phase?: string;                 // строка недели цикла, напр. 'Разгрузка 60%'
  ex: (Move & { rows: Row[] })[];
};

type Row = {
  w: string | number;             // кг; '' = не заполнено; для timed = '0'
  r: string | number;             // повторы (целое); для timed = '0'
  done: boolean;
  kind?: 'work' | 'warmup' | 'drop';   // отсутствует = work
  rir?: string | number;          // 0..5 | ''
  seconds?: number;               // фактическое время (time/cardio)
  distance?: number;              // км
  resistance?: number;
  incline?: number;               // %
  pulse?: number;                 // уд/мин (0..260)
  logged?: number;                // epoch ms отметки выполнения
};

type Measurement = { date: DateStr; weight?: number; chest?: number; waist?: number; hips?: number; arm?: number; thigh?: number; calf?: number };
type Food = { id: string; date: DateStr; name: string; meal?: 'Завтрак'|'Обед'|'Ужин'|'Перекус'|string; k: number; p: number; f: number; c: number };

type Training = {
  custom?: CatalogItem[];         // личные упражнения (id 'personal-<uuid>', category 'personal')
  signal?: boolean;               // звук/вибрация конца отдыха
  mode?: 'legacy' | 'fixed' | 'cycle' | 'adaptive';   // порядок тренировок
  goal?: number;                  // тренировок за 7 дней (1..14), дефолт 2
  gyms?: Gym[];
  gym?: number;                   // индекс текущего зала
  steps?: Record<string /*identity*/, number>;        // шаг веса по упражнению
  auto?: boolean;                 // подсказки веса (false = выкл)
  calendar?: Record<DateStr, { plan: string; day: string }[]>;
  check?: Record<DateStr, [number, number, number, number, number]>; // сон, энергия, усталость, боль, настроение (1..5)
  cycle?: string;                 // строки-недели, '\n', с 'NN%'
  start?: DateStr;                // начало цикла
  versions?: Plan[];              // до 12 прежних версий программ, новые в начале
  trash?: Record<SessionKey, Session>;                // корзина
  aliases?: Record<string, string>;                   // объявлено, не используется
};
type Gym = { name: string; bar: number; plates: number[]; equipment: string[]; excluded: string /*через запятую*/; step: number; max: number; machines: Record<string /*identity*/, string> };
type CatalogItem = { name: string; english: string; id: string; primary: string; secondary: string[]; images: string[]; equipment: string; category: string; mode: Mode };
```

### Раскладка по серверным записям
- `@settings` → объект с ключами `active, plans, rest, body, measurements, profile, food, water, training, nutritionGoals, theme, accent` (только присутствующие).
- `<SessionKey>` → `Session` либо `null`.
- `version`, `revision`, `sessions` на сервер не пишутся (собираются `diaryFrom`).

### Проверка формы при чтении (`hasDiaryShape`)
Мягкая: `version === 3`; дерево без `__proto__/constructor/prototype` и без нечисловых Number; `plans[].{id,name,days[].{id,name,ex[].name}}`; `sessions` — объект, у каждой `date` (валидная), `finished: boolean`, `ex[].rows[].done: boolean`; `body[].date`; опциональные `food`, `measurements`, `profile`, `water`, `nutritionGoals`. Остальные поля не проверяются.

## 9. Форматы файлов экспорта/импорта (`src/diary-format.js::parseBackup`)

| Формат | Признак | Структура | Обработка |
|---|---|---|---|
| Полная копия | `format: 'gym-full-v1'` | `{format, created: ISO, state: Diary, photos: EncodedPhoto[]}` | `state` → строгая валидация; фото = inline `state.progressPhotos` + `photos` |
| «Голый» дневник v3 | `version: 3`, без `format` | `Diary` (как лежал в localStorage; может содержать `progressPhotos` и `revision`) | строгая валидация; `progressPhotos` вынимаются в фото |
| Копия фото | `format: 'gym-photos-v1'` | `{format, photos: EncodedPhoto[]}` | `state: null`, только фото |
| Legacy v2 | нет `version` и `format` | `Record<'YYYY-MM-DD\|<индекс дня базовой программы>', Record<'<упр>-<подход>-(w\|r\|done)', string\|boolean>>` | `legacyDiary`: строится v3 с программой `base`, все тренировки `finished:false`, строк не меньше плановых и максимального индекса (< 30) |

`EncodedPhoto = {id: string, date: DateStr, data: 'data:image/<type>;base64,…'}`; отображаемые типы: jpeg, png, webp, gif, avif, heic, heif, bmp, tiff.

Имена файлов, которые создаёт приложение: `gym-full-<дата>.json`, `gym-local-<дата>.json`, `gym-local-conflict.json`, `gym-before-cloud-restore.json`, `gym-unsaved.json`, `gym-older-version.json`, `gym-recovery-<дата>.json`, `gym-before-import-<дата>.json`, `gym-photos.json`, `gym-<дата>.png`, `gym-<дата>.ics`. Файлы `gym-local-conflict.json`, `gym-before-cloud-restore.json`, `gym-unsaved.json` — «голый» v3 с полем `revision`.

Строгая валидация импорта (`diary()`): строки `active/theme/accent`; числа `rest/revision`; программы и дни с непустыми id; упражнение: непустое `name`, строки `id/reps/svg/mode/note/superset`, числа `sets/rest/seconds`, `sets` — целое 1..30 (в программе обязательно); строки тренировки: `done: boolean`, `kind` строка, числа ≥ 0 `w/r/rir/seconds/distance/resistance` (пустая строка допустима); ключ тренировки ровно из трёх частей, `session.date` = дате ключа, `plan/day` совпадают с ключом (или дописываются); `body[].w` обязателен; `measurements` 7 числовых полей; `food` — `name`, `k/p/f/c`; `water` — ключи-даты, числа; `nutritionGoals`; `profile` (`name/goal` строки, `height/weight` числа). Поля `incline`, `pulse`, `logged`, `training.*`, Prescription-поля не валидируются (проходят как есть). После разбора из состояния удаляются `progressPhotos` и `revision`.

## 10. Замечания к переносу данных

- Production-БД дневников не содержит; реальные данные — в браузерах пользователей на старом origin под ключами `gym-product-v3-protected` / `gym-product-v3` (+ фото в IndexedDB `gym-media` или inline `progressPhotos`). Автоматический перенос между origin невозможен — только экспорт файла на старом адресе и импорт на новом.
- Импорт в непустой аккаунт теряет всё, кроме тренировок и программ (см. ARCHITECTURE_AUDIT §3.8) — для миграции нужен полноценный импорт настроек, замеров и питания.
- Фото в новой схеме не имеют хранилища; требуется решение (объектное хранилище/таблица) до миграции.
- При проектировании новой схемы стоит нормализовать: программы, тренировки, подходы, замеры, питание, настройки — отдельные сущности с собственными ревизиями/`updated_at`, дельта-синхронизация, история версий, очистка журнала мутаций.
