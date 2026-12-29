// Тренировка целиком: подходы, навигация по упражнениям, замена и добавление, журнал, итог, отдых, время и кардио.
import {seedDiary} from './data'
import {expect, localRecords, synced, test} from './fixtures'
import {draftOn, logSet, numberField, startToday, swipe, tonnage, toNumber, typeNumber, workoutsOn, type WorkoutData} from './helpers-training'

const restSeconds = async (page: import('@playwright/test').Page) => {
  const label = await page.getByRole('timer').getAttribute('aria-label')
  const [, m, s] = /осталось (\d+):(\d\d)/.exec(label || '') || []
  return m == null ? NaN : Number(m) * 60 + Number(s)
}

test('полная тренировка: подходы, замена, добавление, правка в журнале, итог с тоннажем и рекордом', async ({page, server, signedIn}) => {
  const user = await signedIn(seedDiary)
  await startToday(page)
  await expect(page.getByRole('heading', {name: 'Жим штанги лёжа'})).toBeVisible()
  const weight = page.getByRole('button', {name: /^Вес: .*Изменить/})
  const reps = page.getByRole('button', {name: /^Повторения: .*Изменить/})
  // В прошлый раз было 90 × 7 — это и подставлено.
  await expect(weight).toHaveAccessibleName(/^Вес: 90 кг/)
  await expect(reps).toHaveAccessibleName(/^Повторения: 7 /)

  // Подход 1: шаг веса кнопкой «+».
  await page.getByRole('button', {name: 'Вес: плюс 2,5'}).click()
  await expect(weight).toHaveAccessibleName(/^Вес: 92,5 кг/)
  await logSet(page)
  await expect(page.getByText('Рекорд веса: 92,5 кг')).toBeVisible()
  await expect(page.getByText('1 из 14 подходов')).toBeVisible()

  // Подход 2: вес с цифровой клавиатуры и запас повторов.
  await weight.click()
  await typeNumber(page, '95', 'Вес')
  await expect(weight).toHaveAccessibleName(/^Вес: 95 кг/)
  const rir = page.getByRole('group', {name: 'Запас повторов'})
  await rir.getByRole('button', {name: '1', exact: true}).click()
  await expect(rir.getByRole('button', {name: '1', exact: true})).toHaveAttribute('aria-pressed', 'true')
  await logSet(page)
  // Подходы 3 и 4 — с тем же весом, что предыдущий подход этой тренировки.
  await expect(weight).toHaveAccessibleName(/^Вес: 95 кг/)
  await logSet(page)
  await expect(page.getByText('3 из 14 подходов')).toBeVisible()
  await logSet(page)
  await expect(page.getByText('4 из 14 подходов')).toBeVisible()

  // Упражнение закончено — приложение само перешло к следующему. Стрелки и свайп листают упражнения.
  await expect(page.getByRole('heading', {name: 'Жим гантелей на наклонной скамье'})).toBeVisible()
  await page.getByRole('button', {name: 'Предыдущее упражнение'}).click()
  await expect(page.getByRole('heading', {name: 'Жим штанги лёжа'})).toBeVisible()
  await expect(page.getByRole('group', {name: 'Подходы'}).getByRole('button', {name: /^Подход \d: 9/})).toHaveCount(4)
  await swipe(page, {x: 300, y: 300}, {x: 60, y: 310})
  await expect(page.getByRole('heading', {name: 'Жим гантелей на наклонной скамье'})).toBeVisible()
  await swipe(page, {x: 60, y: 300}, {x: 300, y: 310})
  await expect(page.getByRole('heading', {name: 'Жим штанги лёжа'})).toBeVisible()
  await swipe(page, {x: 200, y: 200}, {x: 180, y: 420})               // вертикальный жест упражнение не листает
  await expect(page.getByRole('heading', {name: 'Жим штанги лёжа'})).toBeVisible()
  await page.getByRole('button', {name: 'Следующее упражнение'}).click()

  // Замена: тренажёр занят — берём другое из каталога.
  await page.getByRole('button', {name: 'Действия с упражнением'}).click()
  await page.getByRole('dialog', {name: 'Жим гантелей на наклонной скамье'}).getByRole('button', {name: /Заменить упражнение/}).click()
  await page.getByRole('dialog', {name: 'Чем заменить'}).getByRole('button', {name: 'Весь каталог'}).click()
  const catalogSheet = page.getByRole('dialog', {name: 'Чем заменить'})
  await catalogSheet.getByRole('searchbox').fill('жим гантелей лёжа')
  await catalogSheet.getByRole('button', {name: /^Жим гантелей лёжа Грудь/}).click()
  await expect(page.getByRole('heading', {name: 'Жим гантелей лёжа', exact: true})).toBeVisible()
  await expect(page.getByText('Упражнение 2 из 4')).toBeVisible()
  await expect(page.getByText('4 из 14 подходов')).toBeVisible()        // число подходов от замены не изменилось
  await expect(weight).toHaveAccessibleName(/^Вес: не указано/)
  await weight.click()
  await typeNumber(page, '30', 'Вес')
  await expect(reps).toHaveAccessibleName(/^Повторения: 12 /)   // цель из диапазона 8–12
  await logSet(page)
  await expect(page.getByText('5 из 14 подходов')).toBeVisible()

  // Лишний подход.
  const chips = page.getByRole('group', {name: 'Подходы'})
  await expect(chips.getByRole('button', {name: /^Подход \d/})).toHaveCount(3)
  await chips.getByRole('button', {name: 'Добавить подход'}).click()
  await expect(chips.getByRole('button', {name: /^Подход \d/})).toHaveCount(4)
  await expect(page.getByText('5 из 15 подходов')).toBeVisible()

  // Новое упражнение посреди тренировки.
  await page.getByRole('button', {name: 'Действия с упражнением'}).click()
  await page.getByRole('dialog', {name: 'Жим гантелей лёжа'}).getByRole('button', {name: 'Добавить упражнение'}).click()
  const picker = page.getByRole('dialog', {name: 'Упражнения'})
  await picker.getByRole('searchbox').fill('подъём штанги на бицепс')
  await picker.getByRole('button', {name: /^Подъём штанги на бицепс Бицепс/}).first().click()
  await picker.getByRole('button', {name: 'Добавить: 1'}).click()
  await expect(page.getByText('Упражнение 5 из 5')).toBeVisible()
  await expect(page.getByRole('heading', {name: /Подъём штанги на бицепс/})).toBeVisible()
  await weight.click()
  await typeNumber(page, '32,5', 'Вес')
  await expect(weight).toHaveAccessibleName(/^Вес: 32,5 кг/)
  await page.getByRole('button', {name: 'Повторения: минус 1'}).click()
  await page.getByRole('button', {name: 'Повторения: минус 1'}).click()
  await expect(reps).toHaveAccessibleName(/^Повторения: 10 /)
  await logSet(page)
  await expect(page.getByText('6 из 18 подходов')).toBeVisible()

  // Журнал: таблицы подходов. Первый подход жима был разминкой с 60 кг — исправляем.
  await page.getByRole('button', {name: 'Вся тренировка'}).click()
  await expect(page).toHaveURL(/#\/workout\/[\w-]+$/)
  const bench = page.getByRole('region', {name: 'Жим штанги лёжа', exact: true})
  await bench.getByRole('button', {name: 'Подход 1, вес: 92,5. Изменить'}).click()
  await typeNumber(page, '60', /^Вес · подход 1/)
  await expect(bench.getByRole('button', {name: 'Подход 1, вес: 60. Изменить'})).toBeVisible()
  await bench.getByRole('button', {name: /^Подход 1: тип и запас повторов/}).click()
  const setSheet = page.getByRole('dialog', {name: 'Подход 1'})
  await setSheet.getByRole('group', {name: 'Тип подхода'}).getByRole('button', {name: 'Разминка'}).click()
  await expect(setSheet.getByText('Не учитывается в тоннаже и рекордах.')).toBeVisible()
  await setSheet.getByRole('button', {name: 'Готово'}).click()
  await expect(bench.getByRole('button', {name: 'Подход 1: тип и запас повторов — разм.'})).toBeVisible()

  // Тоннаж считаем сами: разминка не входит. 95×7 ×3 + 30×12 + 32,5×10.
  const expected = 95 * 7 * 3 + 30 * 12 + 32.5 * 10
  const totals = page.getByRole('region', {name: 'Итоги тренировки'})
  await expect.poll(async () => toNumber(await totals.locator('.stat').filter({hasText: 'Тоннаж'}).locator('.stat-value').textContent())).toBe(expected)

  await page.getByRole('button', {name: 'Завершить тренировку'}).click()
  const confirm = page.getByRole('dialog', {name: 'Завершить тренировку?'})
  await expect(confirm).toContainText('Сделано 6 из 18 подходов')
  await confirm.getByRole('button', {name: 'Завершить'}).click()

  // Итог.
  await expect(page.getByRole('heading', {level: 1, name: 'Тренировка с рекордом'})).toBeVisible()
  const hero = page.locator('.summary-hero')
  expect(toNumber(await hero.getAttribute('aria-label'))).toBe(expected)
  await expect(hero).toHaveAttribute('aria-label', /кг$/)
  await expect(page.locator('.stat').filter({hasText: 'Подходы'}).locator('.stat-value')).toHaveText('6')
  await expect(page.locator('.stat').filter({hasText: 'Упражнений'}).locator('.stat-value')).toHaveText('3')
  await expect(page.getByRole('heading', {name: 'Рекорды'})).toBeVisible()
  const record = page.getByRole('button', {name: /Жим штанги лёжа.*Рекорд веса/})
  await expect(record).toContainText('95 × 7')
  await page.getByRole('button', {name: 'Готово', exact: true}).click()
  await expect(page).toHaveURL(/\/(#\/?)?$/)
  await expect(page.getByRole('region', {name: 'Тренировка дня'}).getByRole('heading', {name: 'Тренировка сделана'})).toBeVisible()

  // На сервере — завершённая тренировка только с выполненными подходами.
  await synced(page)
  const all = workoutsOn(server, user.id)
  expect(all).toHaveLength(37)
  expect(all.filter(w => !w.finished)).toHaveLength(0)
  const saved = all.find(w => w.date === '2026-12-29')!
  expect(saved).toMatchObject({finished: true, planId: 'base', dayId: 'd0', name: 'Верх A'})
  expect(saved.items.map(item => item.name)).toEqual(['Жим штанги лёжа', 'Жим гантелей лёжа', 'Подъём штанги на бицепс'])
  expect(saved.items.flatMap(item => item.sets).every(set => set.done === true)).toBe(true)
  expect(saved.items.map(item => item.sets.length)).toEqual([4, 1, 1])
  expect(saved.items[0].sets[0]).toMatchObject({kind: 'warmup', weight: 60, reps: 7})
  expect(saved.items[0].sets[1]).toMatchObject({weight: 95, reps: 7, rir: 1})
  expect(saved.items[0].sets[1].kind).toBeUndefined()
  expect(saved.items[1].sets[0]).toMatchObject({weight: 30, reps: 12})
  expect(saved.items[2].sets[0]).toMatchObject({weight: 32.5, reps: 10})
  expect(tonnage(saved)).toBe(expected)
  const local = (await localRecords(page, user.id, 'workout')).find(r => (r.data as WorkoutData).date === '2026-12-29')!
  expect((local.data as WorkoutData).finished).toBe(true)
})

test('таймер отдыха: запускается сам, меняется кнопками, переживает уход с экрана, убирается', async ({page, signedIn}) => {
  const user = await signedIn(seedDiary)
  await startToday(page)
  await expect(page.getByRole('timer')).toHaveCount(0)
  await logSet(page)
  const timer = page.getByRole('timer')
  await expect(timer).toBeVisible()
  const start = await restSeconds(page)
  expect(start).toBeGreaterThan(84)                                   // общий отдых — 90 секунд
  expect(start).toBeLessThanOrEqual(90)

  await timer.getByRole('button', {name: 'Плюс 30 секунд'}).click()
  await expect.poll(() => restSeconds(page)).toBeGreaterThan(110)
  expect(await restSeconds(page)).toBeLessThanOrEqual(120)
  await timer.getByRole('button', {name: 'Минус 15 секунд'}).click()
  await expect.poll(() => restSeconds(page)).toBeLessThanOrEqual(105)
  expect(await restSeconds(page)).toBeGreaterThan(92)

  // Свернули тренировку: отдых виден на плашке внизу и продолжает идти.
  await page.getByRole('button', {name: 'Свернуть тренировку'}).click()
  const bar = page.getByRole('button', {name: 'Вернуться к тренировке'})
  await expect(bar).toContainText('Отдых')
  await expect(bar).toContainText(/1:[0-4]\d/)
  await page.getByRole('navigation', {name: 'Основная навигация'}).getByRole('button', {name: 'Прогресс'}).click()
  await expect(page).toHaveURL(/#\/progress/)
  await expect(page.getByRole('button', {name: 'Вернуться к тренировке'})).toContainText('Отдых')
  await page.getByRole('button', {name: 'Вернуться к тренировке'}).click()
  await expect(timer).toBeVisible()
  const back = await restSeconds(page)
  expect(back).toBeGreaterThan(80)
  expect(back).toBeLessThanOrEqual(105)

  // Пропуск отдыха.
  await timer.getByRole('button', {name: 'Убрать таймер'}).click()
  await expect(timer).toHaveCount(0)
  expect(await page.evaluate(account => localStorage.getItem('gym4:rest:' + account), user.id)).toBeNull()
  await page.reload()
  await expect(page.getByText('1 из 14 подходов')).toBeVisible()
  await expect(page.getByRole('timer')).toHaveCount(0)
  // Следующий подход снова запускает отдых; отмена подхода его убирает.
  await logSet(page)
  await expect(timer).toBeVisible()
  await page.getByRole('button', {name: 'Отменить'}).click()
  await expect(timer).toHaveCount(0)
  await expect(page.getByText('1 из 14 подходов')).toBeVisible()
})

test('отдых, который закончился, сообщает об этом на экране', async ({page, signedIn}) => {
  await signedIn(seedDiary)
  await startToday(page)
  await logSet(page)
  const timer = page.getByRole('timer')
  for (let i = 0; i < 6; i++) await timer.getByRole('button', {name: 'Минус 15 секунд'}).click()
  await expect(timer).toHaveAttribute('aria-label', 'Отдых закончился')
  await expect(timer).toContainText('Пора')
  await expect(timer.getByRole('button', {name: 'Минус 15 секунд'})).toHaveCount(0)
})

test('упражнение на время и кардио: свои поля ввода, секунды и дистанция сохраняются', async ({page, server, signedIn}) => {
  const user = await signedIn()
  await page.getByRole('button', {name: 'Свободная тренировка'}).click()
  await page.getByRole('dialog', {name: 'Выбор тренировки'}).getByRole('button', {name: /Свободная тренировка/}).click()
  const first = page.getByRole('dialog', {name: 'С чего начнём?'})
  await first.getByRole('searchbox').fill('беговая дорожка')
  await first.getByRole('button', {name: /^Бег на беговой дорожке/}).click()

  // Кардио: секундомер, дистанция и пульс вместо веса и повторов.
  await expect(page.getByRole('heading', {name: 'Бег на беговой дорожке'})).toBeVisible()
  await expect(page.getByRole('button', {name: /^Вес: /})).toHaveCount(0)
  await expect(page.getByRole('button', {name: /^Повторения: /})).toHaveCount(0)
  await expect(page.getByRole('group', {name: 'Запас повторов'})).toHaveCount(0)
  await expect(numberField(page, 'Дистанция')).toBeVisible()
  await expect(numberField(page, 'Пульс')).toBeVisible()
  // Без времени подход не записывается.
  await logSet(page)
  await expect(page.getByText('Запусти секундомер или введи время')).toBeVisible()
  await expect(page.getByText('0 из 1 подходов')).toBeVisible()
  await page.getByRole('button', {name: /^Время .*Ввести вручную/}).click()
  await typeNumber(page, '1500', 'Время, секунды')
  await expect(page.getByRole('button', {name: 'Время 25:00. Ввести вручную'})).toBeVisible()
  await numberField(page, 'Дистанция').click()
  await typeNumber(page, '4,2', 'Дистанция')
  await numberField(page, 'Пульс').click()
  await typeNumber(page, '148', 'Пульс')
  await logSet(page)
  await expect(page.getByText('1 из 1 подходов')).toBeVisible()

  // Планка: только секундомер, который действительно идёт.
  await page.getByRole('button', {name: 'Добавить упражнение'}).click()
  const picker = page.getByRole('dialog', {name: 'Упражнения'})
  await picker.getByRole('searchbox').fill('планка')
  await picker.getByRole('button', {name: /^Планка Пресс/}).click()
  await picker.getByRole('button', {name: 'Добавить: 1'}).click()
  await expect(page.getByRole('heading', {name: 'Планка'})).toBeVisible()
  await expect(page.locator('.field:has(> span:text-is("Дистанция"))')).toHaveCount(0)
  await expect(page.getByRole('button', {name: /^Вес: /})).toHaveCount(0)
  await expect(page.getByText('цель 0:30')).toBeVisible()
  // Подход 1: секундомер идёт, подход записывается прямо с него.
  await page.getByRole('button', {name: 'Старт'}).click()
  await expect(page.getByRole('button', {name: 'Пауза'})).toBeVisible()
  await expect(page.getByRole('button', {name: /^Время 0:0[1-9]\. Ввести вручную/})).toBeVisible()
  await logSet(page)
  await expect(page.getByText('2 из 4 подходов')).toBeVisible()
  // Подход 2: с паузой. Секундомер нового подхода начинается с нуля.
  await expect(page.getByRole('button', {name: 'Время 0:00. Ввести вручную'})).toBeVisible()
  await page.getByRole('button', {name: 'Старт'}).click()
  await expect(page.getByRole('button', {name: /^Время 0:0[1-9]\. Ввести вручную/})).toBeVisible()
  await page.getByRole('button', {name: 'Пауза'}).click()
  await expect(page.getByRole('button', {name: 'Дальше'})).toBeVisible()
  await logSet(page)
  // Третий подход — время вручную.
  await page.getByRole('button', {name: /^Время .*Ввести вручную/}).click()
  await typeNumber(page, '45', 'Время, секунды')
  await expect(page.getByRole('button', {name: 'Время 0:45. Ввести вручную'})).toBeVisible()
  await logSet(page)
  await expect(page.getByText('4 из 4 подходов')).toBeVisible()

  await synced(page)
  const draft = draftOn(server, user.id)!
  expect(draft.items[0].sets[0]).toMatchObject({done: true, seconds: 1500, distance: 4.2, pulse: 148})
  expect(draft.items[1].sets[0].done).toBe(true)
  expect(draft.items[1].sets[0].seconds).toBeGreaterThanOrEqual(1)
  expect(draft.items[1].sets[0].seconds).toBeLessThan(15)
  expect(draft.items[1].sets[1].seconds).toBeGreaterThanOrEqual(1)
  expect(draft.items[1].sets[1].seconds).toBeLessThan(15)
  expect(draft.items[1].sets[2]).toMatchObject({done: true, seconds: 45})

  // Журнал показывает время и дистанцию, итог — число подходов вместо тоннажа.
  await page.getByRole('button', {name: 'Вся тренировка'}).click()
  const run = page.getByRole('region', {name: 'Бег на беговой дорожке'})
  await expect(run.getByRole('button', {name: 'Подход 1, время: 25:00. Изменить'})).toBeVisible()
  await expect(run.getByRole('button', {name: 'Подход 1, дистанция: 4,2 км. Изменить'})).toBeVisible()
  // Все подходы сделаны: пункт меню «Завершить тренировку» завершает её без лишних вопросов.
  await page.getByRole('button', {name: 'Вернуться к подходу'}).click()
  await page.getByRole('button', {name: 'Действия с упражнением'}).click()
  await page.getByRole('dialog', {name: 'Планка'}).getByRole('button', {name: /Завершить тренировку/}).click()
  await expect(page.getByRole('heading', {level: 1, name: 'Тренировка записана'})).toBeVisible()
  await expect(page.locator('.summary-hero')).toHaveAttribute('aria-label', '4 подхода')
  await synced(page)
  const saved = workoutsOn(server, user.id)[0]
  expect(saved.finished).toBe(true)
  expect(saved.items.map(item => item.sets.length)).toEqual([1, 3])
  expect(tonnage(saved)).toBe(0)
})

test('в суперсете подходы чередуются, отдых — только после пары', async ({page, server, signedIn}) => {
  const user = await signedIn(seedDiary)
  await startToday(page)
  // Связываем первые два упражнения в журнале.
  await page.getByRole('button', {name: 'Вся тренировка'}).click()
  await page.getByRole('button', {name: 'Действия: Жим штанги лёжа'}).click()
  await page.getByRole('dialog', {name: 'Жим штанги лёжа'}).getByRole('button', {name: /Суперсет со следующим/}).click()
  await expect(page.getByText('Суперсет 1 · А')).toBeVisible()
  await expect(page.getByText('Суперсет 1 · Б')).toBeVisible()
  await page.getByRole('button', {name: 'Вернуться к подходу'}).click()

  await expect(page.getByRole('heading', {name: 'Жим штанги лёжа'})).toBeVisible()
  await expect(page.getByText('Упражнение 1 из 4 · суперсет')).toBeVisible()
  await logSet(page)
  // Сразу второе упражнение пары, без отдыха.
  await expect(page.getByRole('heading', {name: 'Жим гантелей на наклонной скамье'})).toBeVisible()
  await expect(page.getByRole('timer')).toHaveCount(0)
  await logSet(page)
  // Раунд закончен: отдых и возврат к первому упражнению.
  await expect(page.getByRole('timer')).toBeVisible()
  await expect(page.getByRole('heading', {name: 'Жим штанги лёжа'})).toBeVisible()
  await synced(page)
  const draft = draftOn(server, user.id)!
  expect(draft.items[0].superset).toBeTruthy()
  expect(draft.items[1].superset).toBe(draft.items[0].superset)
  expect(draft.items.map(item => item.sets.filter(set => set.done).length)).toEqual([1, 1, 0, 0])
})

test('уведомление об отдыхе: серверу уходит время окончания, сдвиг его меняет, пропуск — снимает', async ({page, server, signedIn}) => {
  // Подписка устройства подменена: настоящая требует службы уведомлений Apple или Google.
  await page.addInitScript(() => {
    localStorage.setItem('gym4:push', '1')
    const w = window as unknown as Record<string, unknown>
    w.PushManager ??= class {}
    w.Notification = Object.assign(function () {}, {permission: 'granted', requestPermission: async () => 'granted'})
    const registration = {getNotifications: async () => [], pushManager: {getSubscription: async () => ({toJSON: () => ({endpoint: 'https://web.push.apple.com/device-1', keys: {p256dh: 'p', auth: 'a'}})})}}
    Object.defineProperty(navigator.serviceWorker, 'ready', {get: () => Promise.resolve(registration)})
  })
  await signedIn(seedDiary)
  await page.getByRole('region', {name: 'Тренировка дня'}).getByRole('button', {name: 'Начать тренировку'}).click()
  await page.getByRole('button', {name: 'Записать подход'}).click()
  await expect.poll(() => server.reminders.length).toBe(1)
  const first = server.reminders[0]
  expect(first.id).toBe('rest')
  expect(first.subscription!.endpoint).toBe('https://web.push.apple.com/device-1')
  expect(first.title).toBe('Отдых закончился')
  expect(first.body).toBe('Жим штанги лёжа — подход 2')
  // Уходит остаток отдыха в миллисекундах (отдых в тестовом дневнике — 90 секунд), а не время по часам телефона.
  expect(first.in!).toBeGreaterThan(85_000)
  expect(first.in!).toBeLessThanOrEqual(90_000)

  await page.getByRole('button', {name: 'Плюс 30 секунд'}).click()
  await expect.poll(() => server.reminders.length).toBe(2)
  expect(server.reminders[1].in!).toBeGreaterThan(110_000)
  expect(server.reminders[1].in!).toBeLessThanOrEqual(120_000)

  await page.getByRole('button', {name: 'Убрать таймер'}).click()
  await expect.poll(() => server.reminders.length).toBe(3)
  expect(server.reminders[2]).toEqual({id: 'rest', in: null})
})

test('без включённых уведомлений серверу про отдых ничего не уходит', async ({page, server, signedIn}) => {
  await signedIn(seedDiary)
  await page.getByRole('region', {name: 'Тренировка дня'}).getByRole('button', {name: 'Начать тренировку'}).click()
  await page.getByRole('button', {name: 'Записать подход'}).click()
  await expect(page.locator('.rest')).toBeVisible()
  await page.getByRole('button', {name: 'Убрать таймер'}).click()
  expect(server.reminders).toEqual([])
})
