# Gym Next — правила для разработки экранов

React 19 + TypeScript (strict) + Vite. Без новых зависимостей. Только то, что уже в `package.json`.

## Слои

- `src/domain/` — чистая логика (типы `types.ts`, расчёты `metrics.ts`, планирование `planning.ts`, каталог
  `exerciseDatabase.ts` / `exerciseCatalog.ts` / `exerciseMode.ts`, импорт старых форматов `legacy.ts`). Без React и хранилища.
- `src/data/` — хранилище `store.ts`, синхронизация `sync.ts`, операции `actions.ts`, хуки `hooks.ts`, таймер `rest.ts`, API `api.ts`.
- `src/ui/` — дизайн-система: `tokens.css`, `app.css`, `kit.tsx`, `icons.tsx`, `router.ts`.
- `src/screens/`, `src/workout/` — экраны.

## Данные

Всё хранится записями `kind` + `id` (`workout | plan | exercise | body | photo | pref | day`), типы — `DataOf` в `domain/types.ts`.

```tsx
const {store, user, sync, verified} = useApp()
const workouts = useWorkouts()          // Finished[] = Workout & {id}; включает незавершённые и корзину (trashedAt) — фильтруй finishedOnly()
const plans = usePlans()                // без архивных версий
const list = useList('body')            // {id, data}[]
const one = useRecord('workout', id)
const training = usePref('training')    // разделы: training, gyms, calendar, profile, appearance, nutrition, library
void setPref(store, 'training', {goal: 4})
void store.put('body', date, {...})     // сохранить; store.put(kind, id, null) — удалить
store.update('workout', id, draft => { draft.note = '…' })
```

Запись на устройство мгновенная и офлайн; синхронизация сама. Никогда не вызывай `fetch` из экранов (кроме `mediaUrl(id)` для `<img>`).
Идентификаторы: `uid()`; для `body` и `day` id = дата `YYYY-MM-DD`. Даты: `today()`, `shiftDate()`.
Упражнение идентифицируется `exerciseId` (`identity(name)`), а не названием.

## Навигация

`go('/path')`, `back('/fallback')`, `useRoute()` → `{parts, query}`. Маршруты регистрируются в `src/App.tsx` (его правит только ведущий разработчик —
если нужен новый маршрут, напиши об этом в итоговом отчёте). Вложенные экраны начинаются с кнопки назад:

```tsx
<div className="page">
  <button className="back" onClick={() => back('/profile')}><Icon name="back" size={20}/>Профиль</button>
  <header className="page-head"><h1 className="h1">Замеры</h1><div className="page-tools">…</div></header>
  …
</div>
```

## Дизайн-система (обязательно использовать, не изобретать заново)

Классы из `ui/app.css`: `page`, `page-head`, `section`, `section-head`, `panel` (`tight`), `well`, `list` + `item` (компонент `Row`), `plain-list`,
`stats` + `Stat`, `btn` (`primary | ink | ghost | quiet | danger | good`, `lg | sm`, `wide`), `icon-btn`, `btn-row`, `chip` / `chips` (`wrap`), `tag`
(`gold | good | bad | action`), `seg` (`Seg`), `field` + `input | select | textarea`, `search`, `switch` (`Switch`), `banner` (`bad | info`), `empty`
(`Empty`), `cols` / `cols-3` (сетка для экранов ≥900px), `h1 h2 h3 lead small caption muted dim num trunc wrap row row-b col grow gap* mt*`.
Компоненты из `ui/kit.tsx`: `Sheet`, `Confirm`, `toast`, `Seg`, `Switch`, `Empty`, `Row`, `Stat`, `Delta`, `Numpad`, `NumberField`, `LineChart`,
`BarChart`, `HBar`, `Ring`, `Barbell`, `Disclosure`, форматтеры `fmt fmt0 fmtVolume fmtClock fmtDuration fmtDate fmtDateShort fmtDateFull fmtAgo plural count`.
Иконки: `<Icon name=… />`, список имён — `ui/icons.tsx`.

Если не хватает стиля — создай рядом со своим экраном `ИмяЭкрана.css`, импортируй его в экране, используй токены (`var(--…)`) и префикс класса по имени
экрана. `ui/app.css`, `ui/kit.tsx`, `ui/tokens.css`, `App.tsx`, `data/*`, существующие файлы `domain/*` **не редактировать** — если нужна новая
доменная функция, клади её в новый файл `domain/<тема>.ts` с тестом `domain/<тема>.test.ts` (vitest).

### Принципы визуального языка «Блины»

- Спокойный интерфейс; цвет несёт данные. Основное действие — синий `--action`; успех — зелёный; рекорды — золотой (`gold`); опасное — красный.
- Числа — шрифтом `num` (Sofia Sans Condensed), крупно. Текст — Golos Text. Минимальный размер текста 13px (`caption`).
- Не оборачивай каждый элемент в карточку. Списки — `list` с разделителями; показатели — `stats` без рамок; `panel` — только для самостоятельного блока.
- Никаких градиентов, стекла, теней ради красоты, эмодзи, CAPS-надписей, декоративных подписей над заголовками.
- Зоны касания ≥ 48px. Числа вводятся через `NumberField` / `Numpad` (своя клавиатура), а не `<input type="number">`.
- Телефон — главный. На ≥900px экран обязан использовать ширину: `cols` / `cols-3`, а не растянутая колонка.
- Длинные ленты запрещены: группируй, сворачивай второстепенное в `Sheet` или `Disclosure`, давай фильтры.
- Каждый список имеет пустое состояние (`Empty`) с понятным следующим шагом. Удаление — через `Confirm` или `toast` с «Вернуть».
- Даты показываются по-человечески (`fmtDate`, `fmtAgo`), никогда `2026-12-29`. Десятичная запятая (`fmt`).
- Доступность: у кнопок-иконок `aria-label`; состояния — `aria-pressed` / `aria-current`; `label` у полей; видимый фокус уже есть.
- Тексты: русский, на «ты», коротко, глагол в кнопке говорит, что произойдёт («Сохранить замер», не «ОК»). Ошибка объясняет, что случилось и что делать.
- Никаких медицинских утверждений: оценки нагрузки и восстановления подписываются как ориентир.

## Проверка перед сдачей

```bash
cd C:/Users/dimas/Gym-Next/app/web
npx tsc --noEmit        # без ошибок
npx vitest run          # все тесты зелёные
```

Не запускай `npm run build`, dev-сервер и браузер — визуальную проверку делает ведущий. Не делай `git commit`.
Старая версия для справки (только чтение): `C:/Users/dimas/Gym-Next/source/src/`. Инвентарь функций: `C:/Users/dimas/Gym-Next/docs/reengineering/FEATURE_INVENTORY.md`.
Образцы стиля кода и экранов: `src/screens/Today.tsx`, `src/workout/Live.tsx`, `src/workout/Picker.tsx`.
