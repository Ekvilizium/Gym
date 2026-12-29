# CURRENT_STATE — Gym 29.0.0 (commit 11977cf, ветка main)

Источник: чтение кода `source/` (React 19 + TS + Vite, Fastify, PostgreSQL 16). Серверные факты — из проверки координатора.

## 1. Что это за продукт

Мобильный (PWA) дневник силовых тренировок на русском языке. Вход только через Google. Дневник хранится в PostgreSQL по аккаунту, на устройстве лежит рабочая копия (IndexedDB) с очередью неотправленных правок. Гостевого режима нет (`tests/diary.webkit.mjs` это прямо проверяет).

## 2. Точки входа

| Файл | Что это | Собирается Vite | Публикуется |
|---|---|---|---|
| `next.html` → `src/main.tsx` | Основное React-приложение | да (`input.next`) | да: `site/index.html` (через `sed`) и `site/next/index.html` |
| `ui/index.html` → `src/design/showcase.tsx` | Витрина компонентов дизайн-системы | да (`input.showcase`) | да: `site/next/ui/index.html` |
| `index.html` (корень, 75 кБ) | Старое ванильное приложение «Gym Tracker» (inline JS, ключ `gym-product-v3`) | нет | **нет** (`deploy/build` перезаписывает `site/index.html`); используется только `tests/diary.webkit.mjs`, если передать каталог legacy аргументом |
| `sw.js` (корень) | SW старого приложения (`gym-shell-v6`) | нет | **нет** (в `site/sw.js` копируется `preview-sw.js`) |
| `src/LegacyApp.tsx` + `src/legacy-runtime.js` (71 кБ) | То же legacy-приложение, обёрнутое в React-компонент | нигде не импортируется | мёртвый код |

Одно и то же React-приложение доступно по двум адресам: `/` и `/next/`. `src/web-paths.ts::diaryDirectory()` вычисляет каталог ассетов: если путь страницы не заканчивается на `/next/`, добавляется `next/`. Модель — `/next/models/ecorche.meshopt.glb`, фото упражнений — `/exercise-media/…`.

## 3. Сборка и деплой

- `package.json`: `dev` (vite), `build` (`tsc --noEmit && vite build`), `test` (vitest), `test:webkit` (Playwright, `tests/diary.webkit.mjs`), `test:api` (`tests/local-api.sh`). В `DESIGN.md` упомянут `npm run test:cloud` — такого скрипта нет.
- `vite.config.ts`: `base: './'`, два входа; плагин `offline-assets` генерирует `assets/gym.webmanifest`, `assets/gym-icon.svg`, `assets/gym-apple-touch.png`, `assets/Manrope-OFL.txt`, `assets/precache.json` (список всех js/css/ttf + манифест и иконки) и вставляет `<link rel=manifest|icon|apple-touch-icon>` в `next.html`.
- `deploy/build`: `npm test` → `npm run build` → собирает `site/`: `manifest.webmanifest`, `icon.svg`, `exercise-media/` в корень; `dist/{assets,ui}` в `site/next/`; `dist/next.html` → `site/next/index.html` и (с заменой путей `./assets/` → `./next/assets/`, манифест → `./manifest.webmanifest`) → `site/index.html`; `preview-sw.js` → `site/sw.js` и `site/next/sw.js`; проверка git-хеша модели (`72b73aaa…`) и копирование `models/` в `site/next/models/`.
- `deploy/verify`: `test:api` → `deploy/build` → `test:webkit`.
- Автодеплоя нет («Публикация коммита не обновляет сайт автоматически», README). CI-конфигов в репозитории нет.
- Сервер: `deploy/Caddyfile` (Caddy :8443, `admin off`, TLS-ALPN, `reverse_proxy /api/* 127.0.0.1:18443`, `Cache-Control no-cache` на всё, `X-Frame-Options DENY`, `nosniff`; **нет CSP и HSTS**), systemd user units `gym-web`, `gym-api`, `gym-db`, `gym-backup(.timer)` в `deploy/systemd/`. Юнит `gym-port` (UPnP), который есть на сервере, **в репозитории отсутствует**.
- Версия кеша SW задаётся вручную строкой `"v29.0.0-postgres-1"` в `preview-sw.js`.

## 4. Runtime-архитектура

```
Браузер (PWA)
  React SPA (src/main.tsx)  — один бандл 557 кБ + ленивый MuscleModel (three.js) 619 кБ
    ├─ useAccount → POST /api/me, /api/google, /api/logout
    ├─ AccountDiary (src/cloud/sync.ts) — in-memory проекция + IndexedDB-журнал + WAL в localStorage
    │     POST /api/read  (полный снимок)   POST /api/apply (патч с ревизиями)
    └─ экраны читают дневник как JSON-строку: readDiaryRaw() → JSON.parse на каждом рендере
  Service Worker (preview-sw.js) — precache оболочки, cache-first ассеты, network-first HTML
Caddy :8443 (TLS, статика site/, /api/* → 127.0.0.1:18443)
Fastify api/server.mjs (pg Pool max 8, unix-сокет, роль gymapi)
PostgreSQL 16: auth.users, auth.sessions, gym_account_records, gym_account_mutations
```

Маршрутизатора нет: экран — строка в `useState`, сохраняется в `localStorage['gym-react-screen']`. URL не меняется, History API не используется (системная кнопка «Назад» закрывает приложение/уходит со страницы).

## 5. Карта экранов и навигации (`src/main.tsx`)

Нижняя панель (5 вкладок): **Сегодня** (`home`) · **Программы** (`plans`) · **В зал** (`workout`, через `goTrain`) · **Прогресс** (`progress`) · **Профиль** (`profile`). На экране `workout` панель скрыта. Над панелью — кнопка «Продолжить · <тренировка>» / «Отдых m:ss» (`Resume`), если есть незавершённая тренировка с выполненными подходами.

Шапка: логотип «Gym» (→ `home`) или «Назад» (→ родитель из таблицы `parents`), индикатор синхронизации (→ `profile`), аватар-буква (→ `profile`).

| Экран (key) | Компонент | Родитель | Откуда открывается |
|---|---|---|---|
| `home` | `Home.tsx` + `Planner.tsx::TodayExtras` | — | вкладка |
| `workout` | `Workout.tsx` (журнал) / `FocusWorkout.tsx` (пошаговый, портал поверх) | экран-источник | Сегодня, «В зал», Календарь, Resume |
| `plans` | `Plans.tsx` (вкладки «Мои программы» / «Шаблоны» = `TemplateCatalog.tsx`; редактор программы) | — | вкладка |
| `library` | `Library.tsx` + `PersonalExercise.tsx` | plans | Программы → «Библиотека упражнений» |
| `progress` | `Progress.tsx` + `Insights.tsx::Insights` + `ExerciseHistory.tsx` | — | вкладка |
| `calendar` | `Calendar.tsx` + `Planner.tsx::CalendarPlan/Trash` | progress | Сегодня (иконка), Прогресс; также как Sheet в журнале |
| `recovery` / `anatomy` | `Recovery.tsx` + `MuscleModel.tsx` + `Insights.tsx::Breakdown` | progress | Прогресс, Сегодня («Нагрузка») |
| `profile` | список разделов + `LocalScreens(profile)` + `AccountPanel` + «История обновлений» | home | вкладка, аватар |
| `measures` | `Measures.tsx` | profile | Профиль |
| `photos` | `PhotoPreview.tsx` | profile | Профиль |
| `nutrition` | `LocalScreens(nutrition)` | profile | Профиль |
| `coach` | `Coach.tsx` + `Insights.tsx::CoachInsights` | profile | Профиль, Сегодня («Помощник») |
| `settings` | `Settings.tsx` + `Planner.tsx::TrainingSettings` + `Resume.tsx::Versions` | profile | Профиль |
| `backup` | `Backup.tsx` | profile | Профиль |
| Экран входа | `Product` в `main.tsx` + `AccountPanel signInPage` | — | нет сессии |
| Sheet «Что нового» / «История обновлений» | `Releases.tsx` | — | авто при новой сборке / Профиль |

Не подключены к навигации: `Body.tsx` (галерея фото с IndexedDB), `Anatomy.tsx` (старый экран анатомии), `LegacyApp.tsx`.

Состояние пользовательского интерфейса, переживающее перезагрузку: экран (`gym-react-screen`), контекст тренировки (`gym-workout-context:<owner>`), режим фокуса (`gym-focus-open`), дедлайн отдыха, таймер подхода на время, позиция прокрутки по экранам (`sessionStorage gym-scroll-<screen>`).

## 6. Хранилища

### localStorage

| Ключ | Содержимое | Кто пишет |
|---|---|---|
| `gym-cloud-pending:<accountId>:<patchId>` | `{order:number, patch:Patch}` — write-ahead лог патча до фиксации в IndexedDB | `src/cloud/journal.ts::browserWriteAhead` |
| `gym-react-screen` | имя текущего экрана | `main.tsx` |
| `gym-focus-open` | `'1'`/`'0'` — открывать ли пошаговый режим | Home, Planner, Resume, Workout, main |
| `gym-workout-context:<owner>` | `{date,day,plan?,explicit}` — выбранная тренировка (восстанавливается только если экран = workout) | `workout-context.ts` |
| `gym:rest:v2:<owner>:<sessionKey>` | дедлайн отдыха, epoch ms | `rest.ts` |
| `gym-focus-step:<owner>:<sessionKey>` | индекс упражнения, для которого показан экран «Упражнение выполнено» | `FocusWorkout.tsx` |
| `gym-timed:<owner>:<sessionKey>:<ei>:<ri>:<name>` | `{elapsed:sec,start:epochMs}` — секундомер подхода на время | `TimedSet.tsx` |
| `gym:release:<owner>` | номер последней просмотренной сборки релиз-нот | `Releases.tsx` |
| `gym-library-favorites` | `string[]` избранные упражнения (**не привязано к аккаунту, не синхронизируется**) | Library, ExerciseSelect |
| `gym-exercise-recent` | `string[]` до 60 недавних (**не привязано к аккаунту**) | ExerciseSelect |
| `gym-product-v3-protected` | гостевой (локальный) дневник v3 — `KEY` | `diary-store.js` (в проде только читается для импорта) |
| `gym-product-v3` | дневник v3 старого приложения — `LEGACY_KEY` | legacy `index.html` |
| `gym-product-v3-before-protection` | копия старого дневника перед первой «защищённой» записью | `diary-store.js` |
| `gym-product-v3-migration-marker` | отпечаток FNV-1a старого дневника, если копия не влезла в квоту | `diary-store.js` |
| `gym-product-v3-recovery` | сырой нечитаемый дневник | `diary-store.js::recoveryCopy` |
| `gym-v2` | самый старый формат (плоские ключи `дата\|индексДня` → `{"0-1-w":…}`) | только чтение |

### sessionStorage

`gym-workout-owner` (id аккаунта или `guest`), `gym-workout-context`, `gym-scroll-<screen>`, `gym-rest-end` (только удаляется — остаток старого таймера).

### IndexedDB

| БД (v1) | Store | Ключ | Значение |
|---|---|---|---|
| `gym-cloud-work` | `accounts` | accountId (out-of-line) | `Journal {generation, base: Records, pending: Patch[], recovery?: string}` — рабочая копия аккаунта |
| `gym-media` | `photos` | `id` | `{id,date,data:ArrayBuffer,mime}` — фото прогресса (используется только мёртвым `Body.tsx`, legacy-миграцией и экспортом локального дневника) |
| `gym-diary-backups` | `snapshots` | `id` | `before-import` `{raw, records[]}`; `before-protection` `{raw}` |

### Cache Storage

`gym-required-react-root-v29.0.0-postgres-1` (SW со scope `/`) и `gym-required-react-next-v29.0.0-postgres-1` (scope `/next/`). При активации удаляются `gym-react-shell-*`, старые версии своего префикса и (для корня) `gym-shell-*`.

### Cookies

`__Host-gym` (токен сессии, HttpOnly, Secure, SameSite=Lax, 30 дней), `__Host-gym-challenge` (seed для nonce Google, 15 минут).

### Что где живёт

- Дневник (программы, тренировки, замеры, питание, настройки) — PostgreSQL + рабочая копия в `gym-cloud-work`.
- Локально в рабочей копии после `compact()` остаются `@settings`, **30 последних по ключу тренировок** и всё, что затронуто неотправленными патчами (`src/cloud/model.ts::compact`). Полная история есть в памяти только после успешного `read` в текущем сеансе.
- Фото прогресса в аккаунте **не хранятся нигде** (сервер отвергает `progressPhotos`, экран «Фото» — просмотрщик выбранных файлов).
- Избранное/недавние упражнения, UI-состояние, таймеры — только localStorage устройства.

## 7. Service worker (`preview-sw.js`, публикуется как `/sw.js` и `/next/sw.js`)

- Регистрация: `main.tsx` → `navigator.serviceWorker.register('./sw.js')`. Так как приложение отдаётся по `/` и `/next/`, возможны **два независимых SW** с отдельными кешами.
- `install`: скачивает `next/assets/precache.json`, кладёт в кеш корень (`ROOT`) и все js/css/ttf/манифест/иконки с `cache:'reload'`; для корня дополнительно `manifest.webmanifest`, `icon.svg`; затем best-effort — все файлы из `exercise-media/catalog.json` (48 jpg). Если precache.json недоступен — установка падает. В конце `skipWaiting()`.
- `activate`: удаляет старые кеши, `clients.claim()` — новый SW сразу перехватывает уже открытые вкладки.
- `fetch` (только GET своего origin):
  - навигация на `ROOT`/`index.html` — **network-first с таймаутом 3 с**, ответ кладётся в кеш под ключом ROOT, при ошибке — кеш. Навигации с `?code|error|error_code` пропускаются (остаток OAuth-редиректа Supabase).
  - `assets/`, `models/`, `exercise-media/`, манифест — **cache-first**, при промахе сеть (3 с) и запись в кеш.
  - `/api/*` (POST) не перехватывается.
- Стратегия обновления: новая версия подтягивается, только если изменился байт-в-байт `sw.js` (нужно вручную менять строку `CACHE`). Уведомления «доступно обновление» нет. Из-за `skipWaiting`+удаления старого кеша открытая старая вкладка может не догрузить ленивый чанк (`MuscleModel`) — `ScreenBoundary` покажет «Не удалось открыть раздел → Обновить».
- Фото упражнений вне локального пакета (849 из 873 упражнений с фото) грузятся с `raw.githubusercontent.com/yuhonas/free-exercise-db` и SW не кешируются.
- **Офлайн-запуск**: оболочка открывается из кеша, но `useAccount` требует успешного `POST /api/me`; без сети пользователь видит экран входа с «Сервер недоступен» — дневник недоступен до появления сети (см. TECHNICAL_DEBT C1).

## 8. PWA-манифест

Два манифеста с одинаковым содержимым: `manifest.webmanifest` (корень, `start_url: ./`, `scope: ./`) и генерируемый `next/assets/gym.webmanifest` (`start_url: ../`, `scope: ../`, т.е. `/next/`). `name: Gym Tracker`, `short_name: Gym`, `display: standalone`, `background_color`/`theme_color: #0b0b0c`, иконки: `icon.svg` (any) и PNG 180×180. Нет PNG 192/512 и maskable-иконки (Android покажет SVG/урезанную иконку), нет `id`, `lang`, `orientation`, `shortcuts`, `screenshots`. `theme-color` меняется в рантайме при светлой теме (`Settings.tsx::applyAppearance`).

## 9. Алгоритмы

### 9.1 Идентичность упражнения
`training.ts::identity(name)` = `lookup(name)?.id` (каталог: по нормализованному RU/EN-названию, алиасу из `exerciseDatabase.ts::aliases` или личному упражнению) либо `'custom:' + name.trim().toLowerCase().replace('ё','е')`. Вся история, рекорды и шаги веса связываются по этому id. `movementId` сохраняется в упражнение при `prepare()`/замене, но при чтении истории **не используется** — всегда пересчитывается из имени.

### 9.2 Подсказка веса (`engine.ts::suggest`, `training.ts::advice`)
`suggest(e, step=2.5)`:
1. `null`, если упражнение «с противовесом» (`/^(Подтягивания|Отжимания).*гравитрон/i`).
2. Берутся строки с `kind` пустым или `work`. Цель повторений = **последнее число** в строке `reps` («8–12» → 12).
3. `null`, если нет строк/цели, шаг невалиден, любая рабочая строка не выполнена, вес ≤ 0 / не число или повторы ≤ 0, либо **веса рабочих подходов различаются**.
4. `increase` = все рабочие подходы ≥ цели и (RIR не указан или RIR ≥ 1).
5. Результат `{weight: round2(вес + (increase ? step : 0)), increase}`.

`advice(e, training, config=e)`:
- `null`, если `training.auto === false`, `config.strategy === 'manual'` или упражнение на время.
- шаг = `stepFor`: `training.steps[identity]` → `config.step` → (гантели по каталогу или `/гантел|молотк/` ? `gym.step` (по умолчанию 1) : 2.5).
- рост разрешён, только если `suggest.increase`, стратегия не `reps`, и (если задан `config.reserve`) у каждого рабочего подхода RIR указан и ≥ reserve; для гантелей — новый вес ≤ `gym.max` (50 по умолчанию).
- иначе `{increase:false, weight: вес первого рабочего подхода}`.

Источник «прошлого» упражнения: журнал — последняя завершённая тренировка раньше даты с тем же identity, цель повторов берётся из **прошлой** записи; пошаговый режим — то же, но `reps` из текущей; «Прогресс»/«Помощник» — последняя запись упражнения по **имени** (не identity).

### 9.3 Оценка 1ПМ и тренд (`progression.ts`)
- 1ПМ (Эпли): `w × (1 + r/30)`, при `r = 1` → `w`; учитываются только выполненные рабочие подходы с целым `r` от 1 до 10 и `w > 0`.
- `progression(sessions, name)`: по каждой завершённой тренировке — максимум 1ПМ; берутся последние 4 точки; `baseline = среднее(1,2)`, `latest = среднее(3,4)`, `change% = (latest/baseline − 1)·100`; `> 2` → `up`, `< −5` → `down`, иначе `steady`; меньше 4 точек → `insufficient`.
- `Insights.tsx::CoachInsights` считает иначе: `(w || 1) × (1 + r/30)` без ограничения 10 повторов и без исключения для r=1; «снижение» при `scores[0]/scores[-1] < 0.95` по ≤5 последним, «плато» при `max/min < 1.02`, «часто пропускается» при ≥2 из 4 последних без рабочих подходов.

### 9.4 Рекорды (три независимые реализации)
1. Итог тренировки (`FocusWorkout.tsx::WorkoutSummary`): максимум веса рабочих подходов > лучшего веса во всех завершённых тренировках до этой даты (по identity); первая запись упражнения рекордом не считается; гравитрон исключён.
2. «Сегодня» (`Planner.tsx::TodayExtras`): проход истории от старых к новым, рекорд недели = лучший вес рабочих подходов > предыдущего максимума.
3. «Прогресс» (`Progress.tsx`): «Рекорды за период» — максимум веса и максимум 1ПМ (Эпли, r ≤ 10) среди рабочих подходов за выбранный период. «Лучший подход» в `ExerciseHistory` — max по весу, затем по повторам.

Рекордов по повторам/объёму/1ПМ с уведомлением нет.

### 9.5 Объём и аналитика
- `engine.ts::volume(session)` = Σ `w × r` по выполненным строкам, кроме упражнений с противовесом. **Разминочные и дроп-подходы входят.** В журнале (`Workout.tsx`) тоннаж считается своей формулой без исключения гравитрона.
- `training.ts::minutes` = `(endedAt − startedAt)/60000`, `startedAt` ставится при первом выполненном подходе.
- `Insights.tsx::totals`: тренировки, минуты (сумма/среднее), средний интервал между записями подходов (по `row.logged`), тоннаж, подходы, повторы, % выполнения (done/all rows), минуты «на время», дистанция; сравнение периода с предыдущим такой же длины; фильтры по программе, группе мышц, упражнению.
- «Сегодня»: неделя = скользящие 7 дней (`date ≥ today−6`), счётчик «N из goal», сумма минут, рабочие подходы по группам мышц.
- `Home.tsx`: тоннаж за 7 дней против предыдущих 7; полоса недели Пн–Вс.
- `Progress.tsx`: период 7/30/90/всё; график максимального рабочего веса по тренировкам; тоннаж 12 последних тренировок; тепловая карта 12 недель (84 дня, уровень = min(3, число тренировок в день)).
- `Coach.tsx`: тоннаж 7 дней vs предыдущие 7; «Энергия и тренировки» — средний тоннаж по оценке энергии (`check[date][1]`).

### 9.6 «Восстановление» / нагрузка по мышцам (`Recovery.tsx`)
Модели восстановления нет. Считаются выполненные подходы `work`+`drop` завершённых тренировок: по основной группе (`classify`) за период N дней, «косвенные» (по `secondary`), за предыдущий период, дата последней нагрузки. Режимы карты: Факт (подходы), План (сумма `sets` активной программы за один проход), Последняя нагрузка (`max(0, period − возраст)`), Распределение (%), Рост (`max(0, sets − previous)`), Косвенная. 3D-модель красит меши: `base #66666f → accent`, интенсивность `0.25 + 0.75·(count/max)`.

### 9.7 Классификация мышц
`exerciseCatalog.ts::muscleInfo(name)`: ручная таблица 35 базовых названий → запись каталога (`primary`, `secondary`) → `{primary:'Другие'}`. Группы каталога: Пресс, Ноги, Бицепс, Плечи, Грудь, Спина, Икры, Ягодицы, Трицепс, Предплечья, Шея. `Insights.tsx::Breakdown` дополнительно делит по regex названия: плечи → задняя/средняя/передняя дельта; ноги → квадрицепсы/задняя поверхность. Меши 3D-модели сопоставляются группам regex-ом по латинским названиям мышц (`MuscleModel.tsx::classify`) — 9 групп, «Предплечья» и «Шея» на модели не подсвечиваются.

### 9.8 Выбор тренировки дня (`training.ts::choose`)
1. Запись календаря на дату (`training.calendar[date]`) для активной программы, ещё не выполненная в этот день, — приоритетна.
2. `cycle` = день после последнего выполненного (по `source || day`) по кругу.
3. Режим `cycle` → `cycle`.
4. `scheduled` = день программы с `weekday == день недели даты`, не выполненный сегодня.
5. Режимы `legacy`/`fixed` (и не задан) → `scheduled`; если ни у одного дня нет привязки к дню недели → `cycle`; иначе `undefined` (день отдыха). В режиме `legacy` `Home.tsx` дополнительно предлагает самый поздний пропущенный на этой неделе день («Пропущенная тренировка»).
6. `adaptive` → пропущенные дни (с привязкой, не выполненные с прошлой своей даты): `missed ∩ cycle` → `scheduled` → `missed[0]` → `cycle`.

День недели дня программы: поле `weekday` или по началу названия («Вторник…»).

### 9.9 Фазы цикла (`phase`, `prepare`)
`training.cycle` — многострочный текст, одна строка = неделя, например `Разгрузка 60%`; `training.start` — дата начала. Номер недели = `floor((date − start)/7 дней) mod число строк`. `prepare(list, week)`: процент из `(\d+)%` (ограничен 10…150, по умолчанию 100) масштабирует **число подходов**: `round(sets × % / 100)`, минимум 1, максимум `30 − warmups`; первые `min(10, warmups)` строк получают `kind:'warmup'` (для упражнений на время разминки нет). Вес/повторы фаза не меняет.

### 9.10 Сокращение по времени (`estimate`, `shorten`)
`estimate(e)` = `(sets + warmups) × ((на время ? seconds||30 : 40) + (rest ?? 90)) + 45` секунд. `shorten(list, limitMin)`: сортировка `required` → `priority` по убыванию; суперсет берётся целиком; группа включается, если обязательна, помещается в бюджет или список ещё пуст; порядок исходный. Варианты лимита в UI: полная / 30 / 45 / 60 мин.

### 9.11 Замена упражнения (`replaceMove`, `alternatives`)
`replaceMove`: если были выполненные подходы — старое упражнение остаётся с ними (и теряет суперсет), следом вставляется новое с `sets = max(1, было − выполнено)`, тем же `rest`/`superset`/`reps`; иначе заменяется на месте. `alternatives` (до 4): кандидаты = `alternate` + каталог; фильтры: другой identity, нет слов из `gym.excluded`, оборудование из `gym.equipment` (если задано), та же основная группа (или это `alternate`); оценка: `alternate` +20, встречалось в истории +2, тот же паттерн (жим/тяга/сгибан/разгибан/присед/press/row/curl/squat) +4, совпадение «наклон» +1, +число общих вторичных мышц.

### 9.12 Калькулятор блинов (`Plates.tsx`)
Жадный алгоритм по убыванию номиналов: остаток `remaining = floor((target − bar)·2)` считается в единицах по 0,5 кг общего веса, пара блинов номинала `kg` занимает `kg × 4` единиц; количество каждого номинала не ограничено; показывается итоговый вес и разница, если точно не набирается. Гриф 5/10/15/20/25; номиналы 25…0,25.

### 9.13 Таймер отдыха (`rest.ts`)
Хранится дедлайн (epoch ms) в localStorage; `remaining = ceil((deadline − now)/1000)`; пересчёт по `pageshow`, `focus`, `storage`, `visibilitychange`, `resume`, тик 250 мс. Длительность: `exercise.rest` → `diary.rest` → 90 с. В суперсете отдых стартует только после второго упражнения раунда; после кардио отдых не запускается.
