# ARCHITECTURE_AUDIT — Gym 29.0.0 (commit 11977cf)

Алгоритмы тренировочной логики (подсказки, 1ПМ, рекорды, выбор дня, фазы, сокращение, замены) описаны в `CURRENT_STATE.md`, раздел 9.

## 1. Структура модулей

```
src/
  main.tsx                 корень: Product (гейт входа) → App (экраны, нижняя навигация)
  cloud/                   аккаунт и синхронизация
    client.ts              fetch-обёртка POST /api/<route>, таймаут 15 с, событие gym-expired
    useAccount.ts          хук: сессия, открытие AccountDiary, расписание синхронизации
    sync.ts                openAccountDiary — движок синхронизации (см. §3)
    model.ts               Records/Patch/Journal, diff, проекция, compact, импорт
    journal.ts             IndexedDB-журнал (CAS по generation) + WAL в localStorage
    AccountPanel.tsx       UI аккаунта, Google-кнопка, индикатор
  diary-store.js           абстракция DiaryStore {read, write, recoveryCopy, legacyChanges};
                           гостевое хранилище на localStorage; selectDiaryStore/diaryStore
  diary-format.js          проверка формы (hasDiaryShape), строгая валидация импорта, legacy v2, фото
  diary-media.js           IndexedDB: фото, копии до импорта/миграции
  diary-dialog.js          ask() — подтверждение на нативном <dialog>
  engine.ts                read(), volume(), suggest(), assisted()   (минифицирован в одну строку)
  progression.ts           тренд 1ПМ                                  (одна строка)
  training.ts              типы домена + advice/choose/phase/estimate/shorten/prepare/replaceMove/alternatives
  exerciseDatabase.ts      каталог (catalog.json), алиасы, личные упражнения, поиск
  exerciseCatalog.ts       muscleInfo/classify, ручная таблица мышц
  exerciseMode.ts          режим упражнения (strength/body/cardio/time/interval)
  exercise-media.ts        локальные/удалённые фото
  rest.ts                  таймер отдыха
  workout-context.ts       выбранная тренировка (дата/день/план)
  drafts.ts                удалить/перенести черновик
  exports.ts               .ics, PNG
  storage.ts               loadState, фото-обёртки
  bootstrap.ts             defaultPlan (+ неиспользуемая initialize())
  Экраны: Home, Workout, FocusWorkout, TimedSet, Plates, Plans, TemplateCatalog, Library,
          PersonalExercise, ExerciseSelect, ExerciseHistory, ExerciseArt, Calendar, Planner,
          Progress, Insights, Recovery, MuscleModel, Coach, Measures, PhotoPreview, LocalScreens,
          Settings, Backup, Releases, Resume, DiaryNotice
  design/                  tokens.css, components.(tsx|css), screens.tsx, icons.tsx, app.css, workout.css, showcase.*
  legacy.css, react-motion.css, suite.css   три более старых слоя стилей (все подключены)
  Мёртвые: LegacyApp.tsx, legacy-runtime.js, Body.tsx, Anatomy.tsx, style.css
api/server.mjs             Fastify, 75 строк
deploy/db/*.sql            схема и функции
```

Зависимости направлены так: экраны → `training.ts`/`engine.ts`/каталог → `diary-store.js` (глобальный синглтон) ← `cloud/sync.ts`. Циклов импорта, ломающих сборку, нет, но слои не разделены: `training.ts` одновременно содержит типы, чистые функции и `update()` с `window.alert`; `Planner.tsx` экспортирует пять несвязанных виджетов для четырёх экранов; `Insights.tsx` — виджеты для трёх экранов; `Resume.tsx` — навигационную функцию, кнопку и список версий программ.

Runtime-зависимости фронтенда: только `react`, `react-dom`, `three`. Бэкенд: `fastify`, `@fastify/cookie`, `@fastify/rate-limit`, `google-auth-library`, `pg`.

## 2. Управление состоянием

- Единственный источник истины — **JSON-строка всего дневника**, возвращаемая `readDiaryRaw()`. Стора/селекторов/редьюсеров нет.
- Подписка: только `App` (`useSyncExternalStore(subscribeDiary, readDiaryRaw)`) — любое изменение дневника перерисовывает всё дерево. Дочерние экраны при каждом рендере сами вызывают `JSON.parse(readDiaryRaw())` (часто по нескольку раз: `diary()`, `settings()`, `loadState()` — в `Home.tsx` ≥ 5 разборов за рендер, в `FocusWorkout`/`Planner`/`Releases` аналогично).
- В режиме аккаунта `readDiaryRaw()` = `sync.ts::raw()` = `JSON.stringify({...JSON.parse(content), revision})` — **каждое чтение заново парсит и сериализует весь дневник**; `loadState()` дополнительно гоняет `hasDiaryShape` по всем тренировкам.
- Запись: «прочитать строку → распарсить → мутировать → `writeDiary(state, expectedRaw)`». Оптимистическая проверка — сравнение строк `expected !== raw()`; при расхождении бросается исключение, экран показывает «Не удалось сохранить…». Результат-промис `write().result` в большинстве мест игнорируется (`Workout.change`, `Plans.commit`, `Settings.update`, `Measures`, `LocalScreens`, `TemplateCatalog`); ожидают его только `training.update`, `drafts.ts`, `Backup`.
- Типы домена объявлены заново почти в каждом файле (`Row`/`Session`/`Plan` — в `engine.ts`, `training.ts`, `Workout.tsx`, `FocusWorkout.tsx`, `Plans.tsx`, `Calendar.tsx`…) и расходятся (например, `rir: string` против `string|number`).
- UI-состояние вне React: localStorage/sessionStorage (см. CURRENT_STATE §6), глобальные синглтоны `accountStore`, `custom` (личный каталог, перезагружается из снапшота в теле рендера `App`).

## 3. Движок синхронизации (`src/cloud/*`)

### 3.1 Модель данных
- **Record** = `{revision:int≥1, value:object|null}`; ключи: `@settings` и `YYYY-MM-DD|planId|dayId`.
- `@settings` содержит **все** нетренировочные поля одним блобом: `active, plans, rest, body, measurements, profile, food, water, training, nutritionGoals, theme, accent` (`model.ts::metadata`). То есть программы, замеры, журнал питания, вода, календарь, корзина (целые тренировки), версии программ, личные упражнения, залы — одна запись с одной ревизией.
- Тренировка — одна запись на ключ; удаление = `value:null` (надгробие с ревизией, живёт вечно).
- **Patch** = `{id: uuid, records: [{key, value, revision: ожидаемая}]}` — весь набор изменившихся записей одной операции записи.
- **Journal** (IndexedDB, по аккаунту) = `{generation, base: Records (подтверждённое сервером), pending: Patch[], recovery?: string}`.
- Видимый дневник = `diaryFrom(staged ∘ pending ∘ base)`; при отсутствии `@settings` подставляются `defaultPlan`, `rest:90`, `body:[]`.

### 3.2 Запись (`write`)
1. Проверка `expected === raw()`, `parseDiary` (форма v3).
2. `makePatch(before, after, currentRecords, uuid)`: сравнение `JSON.stringify` блока настроек и **каждой** тренировки (O(размер дневника) на каждую запись, включая каждый символ в поле веса журнала).
3. Патч кладётся в WAL (`localStorage gym-cloud-pending:<owner>:<id>`), затем в `staged`; статус `saving`; видимая ревизия растёт, рассылается `gym-diary-change`.
4. `saveStaged` (сериализованная очередь `enqueue`): `storage.replace(owner, generation, compact({...current, pending:[…, patch]}))` — CAS по `generation`; при успехе патч удаляется из WAL, промис `result` → `true`, статус `pending`/`offline`.
5. Если CAS не прошёл (другая вкладка) и патча нет в свежем журнале — все staged отклоняются (`result=false`), статус `error`, событие `gym-diary-error` с сырой копией для скачивания.
6. После сохранения запускается `synchronize()`.

Патчи **не объединяются**: 4 нажатия клавиш в поле веса = 4 патча = 4 последовательных `POST /api/apply`.

### 3.3 Сетевой цикл (`cycle`)
```
если офлайн → статус offline
пока есть pending[0]:
    apply(head)  →  conflict: статус conflict, стоп
                 →  applied: base = applyPatch(base, head); pending.shift(); CAS-запись журнала
read() весь аккаунт → если за это время нет новых pending/staged: base = downloaded; статус synced
ошибка сети → error | offline
```
- Запуски: после каждой записи, при открытии, каждые 30 с, на `online`/`offline`/`visibilitychange` (`useAccount.ts`). Каждый завершённый цикл **скачивает весь дневник** (`gym_read_account` без дельт).
- Идемпотентность: повтор того же `patch.id` сервер подтверждает как `applied`.
- Один сетевой цикл одновременно (`network ??= …`); `AbortController` обрывает запросы при закрытии.

### 3.4 Ревизии и конфликты
- Оптимистическая блокировка на запись: сервер применяет патч целиком, только если у **всех** ключей текущая ревизия равна ожидаемой; иначе `{status:'conflict', keys}` и ничего не пишется.
- Клиент **не сливает** и не смотрит на `keys`: статус `conflict` останавливает синхронизацию (очередь блокируется первым же конфликтным патчем — head-of-line). Пользователю доступны: «Скачать локальный вариант» (JSON) и «Загрузить облачный вариант» — `useCloudVersion()`: `base = read()`, `pending = []`, текущий локальный дневник сохраняется строкой в `journal.recovery` (одна копия, перезаписывается; скачивается кнопкой; **никогда не удаляется**, из-за неё журнал не очищается при выходе).
- Так как `@settings` — один блоб, изменение темы на одном устройстве и запись замера/продукта/календаря на другом (офлайн) дают конфликт, при разрешении которого теряется вся локальная очередь, включая тренировки.
- Независимые тренировки с разных устройств не конфликтуют (разные ключи) — покрыто тестом.

### 3.5 Compaction
`compact(journal)` перед каждой записью в IndexedDB оставляет в `base`: `@settings`, 30 последних (по сортировке ключа, т.е. по дате) непустых тренировок и ключи из pending. В памяти (`current`) при этом остаётся некомпактированная версия. Следствия:
- после холодного старта без сети доступны только 30 последних тренировок (рекорды/графики/«прошлый раз» неполные; UI показывает предупреждение);
- надгробия и старые записи из локальной копии выпадают, поэтому офлайн-импорт или создание тренировки на старый ключ может породить патч с ревизией 0 → конфликт при синхронизации.

### 3.6 Восстановление после сбоев
- WAL: если вкладка умерла между `write` и фиксацией в IndexedDB, при следующем открытии патчи из localStorage (отсортированные по `order`) переигрываются (тест «replays a write interrupted…»).
- Гонка двух вкладок: CAS по `generation`; проигравшая вкладка перечитывает журнал, её staged-патчи отклоняются.
- `onblocked` IndexedDB → ошибка «Хранилище … занято другой вкладкой».
- Ошибка открытия (`api.read` при первом входе на устройстве) → экран «Не удалось открыть облачный дневник» + «Повторить подключение».

### 3.7 Изоляция аккаунтов
- Журнал и WAL ключуются по `accountId`; при смене аккаунта `App` пересоздаётся (`key={account.id}`), контекст тренировки сбрасывается (`scopeWorkout`).
- `close(true)` при выходе/размонтировании: если нет pending и recovery — запись аккаунта удаляется из IndexedDB; иначе остаются только «грязные» ключи + pending (в открытом виде, до следующего входа этого же аккаунта).
- Не изолированы: `gym-library-favorites`, `gym-exercise-recent`, `gym-react-screen`, `gym-focus-open`, гостевой дневник.

### 3.8 Импорт (`importLocalDiary`)
- Облако «пустое» (нет ни одной записи) → дневник-источник берётся целиком (настройки + тренировки).
- Иначе: добавляются только тренировки, ключей которых нет среди записей (включая надгробия), и программы с отсутствующими id; **замеры, питание, вода, профиль, training.* из источника отбрасываются молча**.
- Импорт — один патч на весь объём (тело до 8 МБ).

## 4. Аутентификация

1. `POST /api/me` при старте → `{user|null}` по cookie `__Host-gym` (в БД хранится SHA-256 токена).
2. Экран входа: `POST /api/config` → `{clientId, nonce}`; сервер кладёт случайный seed в cookie `__Host-gym-challenge` (15 мин), `nonce = sha256(seed)`.
3. Клиент грузит `https://accounts.google.com/gsi/client`, рендерит кнопку, получает ID-token (`credential`).
4. `POST /api/google {credential}` → `verifyIdToken(audience=clientId)`, проверки `sub`, `email_verified`, `email`, `nonce === sha256(seed)` → upsert `auth.users` по `google_sub` → новый токен 32 байта → `auth.sessions` (TTL 30 дней, без продления) → cookie 30 дней. Попутно удаляются просроченные сессии и прежняя сессия этого браузера.
5. Все остальные маршруты (`read`, `apply`, `release`) требуют, чтобы `body.account === id` пользователя сессии, иначе 401.
6. CSRF-защита: хук `onRequest` требует заголовок `X-Gym: 1`, `Content-Type: application/json` и (если есть `Origin`) совпадения с `https://<Host>`; cookie `SameSite=Lax`.
7. Лимиты: 150 запросов/мин на IP глобально, 30/мин и тело ≤ 16 кБ на `config`/`google`; общее тело ≤ 8 МБ.

Последствия для клиента: без ответа `/api/me` приложение считает пользователя не вошедшим (офлайн-старт невозможен); по истечении 30 дней — принудительный повторный вход, неотправленные изменения ждут в журнале.

## 5. Обработка ошибок

| Слой | Поведение |
|---|---|
| API | единый обработчик: 5xx → `console.error(err.code)` (без стека и контекста), клиенту «Не удалось выполнить запрос.»; 429 — отдельный текст; структурированных логов и health-эндпоинта нет |
| `client.ts` | не-2xx → `Error(value.error)`; 401 → событие `gym-expired`; таймаут 15 с; не-JSON ответ → необработанное исключение парсинга (попадает в общий `catch` вызывающего) |
| Синхронизация | сетевые ошибки → статус `error`/`offline`, повтор по таймеру 30 с без backoff; ошибка локальной записи → `gym-diary-error` + плашка `DiaryNotice` со скачиванием копии |
| Экраны | локальные `try/catch` с текстом «Не удалось сохранить…» (`role="alert"`); `training.update` — `window.alert`; `ScreenBoundary` ловит ошибки рендера экрана и предлагает перезагрузку; отчётов об ошибках (телеметрии) нет |
| SW | падение precache → SW не устанавливается; ошибки фото — тихо |

## 6. Сильные стороны

- Продуманная офлайн-запись: WAL + журнал с CAS + идемпотентные мутации + серверные ревизии; сценарии покрыты 8 тестами (`sync.test.ts`) и SQL-тестом RLS.
- Чистые тестируемые функции тренировочной логики (`engine.ts`, `progression.ts`, `training.ts`), 60 тестов.
- Малый и понятный бэкенд; хранение только хеша токена; `__Host-` cookie; nonce-привязка Google-токена; запись в БД только через одну функцию.
- Строгий валидатор импорта (`diary-format.js`) с защитой от prototype pollution и нормализацией чисел.
- Таймеры на дедлайнах (устойчивы к блокировке экрана), контекст тренировки переживает перезагрузку.
- Дизайн-система на токенах, учёт reduced-motion, safe-area, фокус-ловушка в Sheet.
- Мало зависимостей (3 runtime на фронте, 5 на бэке).

## 7. Слабые стороны

- Дневник как одна строка: O(N) парсинг/сериализация на каждое чтение и запись, перерисовка всего приложения на любое изменение; полная выгрузка дневника с сервера на каждый цикл синхронизации.
- Грубая гранулярность `@settings` → частые конфликты и рост блоба (питание, корзина, версии программ внутри настроек).
- Конфликт = «выбери сторону целиком»; нет слияния, нет истории версий записей на сервере.
- Офлайн-старт невозможен; гостевой слой хранения (`diary-store.js`, миграции, `Backup` без аккаунта) остался, но недостижим.
- Нет маршрутизации/URL, нет поддержки кнопки «Назад».
- Три поколения CSS и два набора классов одновременно; минифицированные исходники; дублирование типов; мёртвые модули (~150 кБ).
- Идентичность упражнения по названию: переименование личного упражнения или изменение каталога рвёт историю; `movementId` записывается, но не читается.
- История привязана к ключу `дата|план|день`: одна тренировка дня программы в сутки (обход — `run-<uuid>`), два способа создания тренировки с разной семантикой (`day` vs `source`).
- Нет наблюдаемости (логи, метрики, отчёты об ошибках), нет CI, деплой вручную.
