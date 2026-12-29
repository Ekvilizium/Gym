// Завершённая тренировка, корзина, список истории и календарь с планированием.
import {readFile} from 'node:fs/promises'
import {day, seedDiary} from './data'
import {expect, localRecords, synced, test} from './fixtures'
import {draftOn, logSet, openPath, openTab, prefOn, typeNumber, workoutsOn, type WorkoutData} from './helpers-training'
import type {FakeServer} from './server'

type Planned = Record<string, {plan: string; day: string}[]>
const openHistory = async (page: import('@playwright/test').Page) => {
  await openTab(page, 'Прогресс')
  await page.getByRole('button', {name: /История тренировок/}).click()
  await expect(page.getByRole('heading', {level: 1, name: 'История'})).toBeVisible()
}
const stat = (scope: import('@playwright/test').Locator, label: string | RegExp) => scope.locator('.stat').filter({hasText: label}).locator('.stat-value')
/** Дневник плюс одна свободная тренировка вчера — чтобы было что фильтровать. */
const seedWithFree = (server: FakeServer, account: string) => {
  seedDiary(server, account)
  const start = Date.parse(day(1)) + 9 * 36e5
  server.put(account, 'workout', 'free1', {date: day(1), name: 'Свободная тренировка', finished: true, source: 'free', startedAt: start, endedAt: start + 20 * 6e4,
    items: [{id: 'f0', exerciseId: 'Barbell_Squat', name: 'Приседания', reps: '8–12', sets: [{done: true, weight: 50, reps: 10}]}]})
}

test('завершённую тренировку можно исправить: правка подхода сохраняется', async ({page, server, signedIn}) => {
  const user = await signedIn(seedDiary)
  await openHistory(page)
  await page.getByRole('button', {name: /^Верх B 26 декабря/}).click()
  await expect(page).toHaveURL(/#\/workout\/w0-2$/)
  const row = page.getByRole('region', {name: 'Горизонтальная тяга блока'})
  // Пока не нажато «Изменить», таблица только для чтения.
  await expect(row.getByRole('button', {name: /Подход 1, вес/})).toHaveCount(0)
  await page.getByRole('button', {name: 'Изменить', exact: true}).click()
  await row.getByRole('button', {name: 'Подход 1, вес: 67,5. Изменить'}).click()
  await typeNumber(page, '72,5', /^Вес · подход 1/)
  await row.getByRole('button', {name: 'Подход 1, повторы: 11. Изменить'}).click()
  await typeNumber(page, '9', /^Повторения · подход 1/)
  await row.getByRole('button', {name: /^Подход 2: тип и запас повторов/}).click()
  const sheet = page.getByRole('dialog', {name: 'Подход 2'})
  await sheet.getByRole('group', {name: 'Запас повторов'}).getByRole('button', {name: '0', exact: true}).click()
  await sheet.getByRole('button', {name: 'Готово'}).click()
  await page.getByRole('button', {name: 'Готово', exact: true}).click()
  await expect(row.getByRole('button', {name: /Подход 1, вес/})).toHaveCount(0)
  await expect(row.getByRole('row').nth(1)).toContainText('72,5')

  await synced(page)
  const saved = server.get(user.id, 'workout', 'w0-2')!.data as WorkoutData
  expect(saved.finished).toBe(true)
  expect(saved.items[0].sets[0]).toMatchObject({weight: 72.5, reps: 9, done: true})
  expect(saved.items[0].sets[1]).toMatchObject({weight: 67.5, reps: 11, rir: 0})
  await page.reload()
  await expect(page.getByRole('region', {name: 'Горизонтальная тяга блока'}).getByRole('row').nth(1)).toContainText('72,5')
})

test('«Возобновить» снова делает тренировку идущей, а длительность после завершения остаётся правдоподобной', async ({page, server, signedIn}) => {
  const user = await signedIn(seedDiary)
  await openPath(page, '/workout/w0-2')
  await expect(stat(page.getByRole('region', {name: 'Итоги тренировки'}), 'Время')).toHaveText(/^1 ч 6\s*мин/)
  await page.getByRole('button', {name: 'Возобновить'}).click()
  await expect(page.getByText('идёт тренировка')).toBeVisible()
  await synced(page)
  expect((server.get(user.id, 'workout', 'w0-2')!.data as WorkoutData).finished).toBe(false)
  // «Сегодня» показывает её как идущую.
  await openTab(page, 'Сегодня')
  const main = page.getByRole('region', {name: 'Тренировка дня'})
  await expect(main.getByRole('heading', {name: 'Верх B'})).toBeVisible()
  await expect(main).toContainText('начата 3 дня назад')
  await main.getByRole('button', {name: 'Продолжить'}).click()
  // Дописываем подход и завершаем.
  await page.getByRole('group', {name: 'Подходы'}).getByRole('button', {name: 'Добавить подход'}).click()
  await logSet(page)
  await page.getByRole('button', {name: 'Завершить тренировку'}).click()
  await expect(page.getByRole('heading', {level: 1, name: /Тренировка (записана|с рекордом)/})).toBeVisible()
  await synced(page)
  const saved = server.get(user.id, 'workout', 'w0-2')!.data as WorkoutData & {startedAt: number; endedAt: number}
  expect(saved.finished).toBe(true)
  expect(saved.date).toBe(day(3))                                     // дата тренировки не переехала на сегодня
  expect(saved.items.flatMap(item => item.sets)).toHaveLength(11)
  // Было 66 минут; дописанный подход занял секунды, а не трое суток.
  const minutes = Math.round((saved.endedAt - saved.startedAt) / 60000)
  expect(minutes).toBeGreaterThanOrEqual(66)
  expect(minutes).toBeLessThanOrEqual(68)
  await expect(stat(page, 'Время')).toHaveText(/^1 ч [678]\s*мин/)
})

test('«Повторить тренировку» начинает сегодня новую с теми же упражнениями', async ({page, server, signedIn}) => {
  const user = await signedIn(seedDiary)
  await openPath(page, '/workout/w0-1')
  await expect(page.getByRole('heading', {level: 1, name: 'Ноги'})).toBeVisible()
  await page.getByRole('button', {name: 'Повторить тренировку'}).click()
  await expect(page).toHaveURL(/#\/live$/)
  await expect(page.getByRole('heading', {name: 'Приседания'})).toBeVisible()
  await expect(page.getByText('0 из 10 подходов')).toBeVisible()
  await synced(page)
  const all = workoutsOn(server, user.id)
  expect(all).toHaveLength(37)
  const draft = draftOn(server, user.id)!
  const source = all.find(w => w.id === 'w0-1')!
  expect(draft).toMatchObject({date: '2026-12-29', name: 'Ноги', planId: 'base', dayId: 'd1'})
  expect(draft.id).not.toBe('w0-1')
  expect(draft.items.map(item => item.exerciseId)).toEqual(source.items.map(item => item.exerciseId))
  expect(draft.items.map(item => item.sets.length)).toEqual(source.items.map(item => item.sets.length))
  expect(draft.items.flatMap(item => item.sets).some(set => set.done || set.weight != null)).toBe(false)
  expect(source.finished).toBe(true)                                  // исходная не тронута
  expect(source.items[0].sets[0].done).toBe(true)

  // Пока идёт одна тренировка, вторую начать нельзя.
  await page.getByRole('button', {name: 'Свернуть тренировку'}).click()
  await openPath(page, '/workout/w0-0')
  await page.getByRole('button', {name: 'Повторить тренировку'}).click()
  await expect(page.getByText(/Сначала заверши или отмени идущую тренировку «Ноги»/)).toBeVisible()
  await synced(page)
  expect(workoutsOn(server, user.id)).toHaveLength(37)
})

test('«В корзину» с отменой; корзина: вернуть, удалить навсегда, очистить', async ({page, server, signedIn}) => {
  const user = await signedIn(seedDiary)
  const trashed = () => workoutsOn(server, user.id).filter(w => w.trashedAt).map(w => w.id).sort()
  await openHistory(page)
  const totals = page.getByLabel('Итого по списку')
  await expect(stat(totals, 'Тренировок')).toHaveText('36')
  await page.getByRole('button', {name: /^Верх B 26 декабря/}).click()
  await page.getByRole('button', {name: 'В корзину'}).click()
  // Вернулись в историю, тренировки в списке нет, но есть «Вернуть».
  await expect(page).toHaveURL(/#\/history$/)
  await expect(stat(totals, 'Тренировок')).toHaveText('35')
  await synced(page)
  expect(trashed()).toEqual(['w0-2'])
  await page.getByRole('status').getByRole('button', {name: 'Вернуть'}).click()
  await expect(stat(totals, 'Тренировок')).toHaveText('36')
  await synced(page)
  expect(trashed()).toEqual([])

  // Три тренировки в корзину.
  for (const id of ['w0-2', 'w0-1', 'w0-0']) {
    await openPath(page, '/workout/' + id)
    await page.getByRole('button', {name: 'В корзину'}).click()
    await expect(page.getByText('Тренировка в корзине').last()).toBeVisible()
  }
  await openPath(page, '/history')
  await expect(stat(totals, 'Тренировок')).toHaveText('33')
  await synced(page)
  expect(trashed()).toEqual(['w0-0', 'w0-1', 'w0-2'])
  // Корзина не влияет на статистику: за 7 дней на «Сегодня» учитывались бы Ноги и Верх B — теперь пусто.
  await page.getByRole('button', {name: 'Корзина, тренировок: 3'}).click()
  const bin = page.getByRole('dialog', {name: 'Корзина'})
  await expect(bin.locator('ul.list > li')).toHaveCount(3)

  // Вернуть одну.
  await bin.locator('li').filter({hasText: 'Верх A'}).getByRole('button', {name: 'Вернуть'}).click()
  await expect(bin.locator('ul.list > li')).toHaveCount(2)
  await synced(page)
  expect(trashed()).toEqual(['w0-1', 'w0-2'])

  // Удалить навсегда одну — с подтверждением; «Отмена» ничего не удаляет.
  await bin.getByRole('button', {name: 'Удалить навсегда: Ноги, 24 декабря'}).click()
  const confirm = page.getByRole('dialog', {name: 'Удалить навсегда?'})
  await confirm.getByRole('button', {name: 'Отмена'}).click()
  await expect(bin.locator('ul.list > li')).toHaveCount(2)
  await bin.getByRole('button', {name: 'Удалить навсегда: Ноги, 24 декабря'}).click()
  await confirm.getByRole('button', {name: 'Удалить навсегда'}).click()
  await expect(bin.locator('ul.list > li')).toHaveCount(1)
  await synced(page)
  expect(server.get(user.id, 'workout', 'w0-1')!.data).toBeNull()
  expect(workoutsOn(server, user.id)).toHaveLength(35)

  // Очистить корзину.
  await bin.getByRole('button', {name: 'Очистить корзину'}).click()
  await page.getByRole('dialog', {name: 'Очистить корзину?'}).getByRole('button', {name: 'Удалить 1 тренировку'}).click()
  await expect(bin.getByRole('heading', {name: 'Корзина пуста'})).toBeVisible()
  await synced(page)
  expect(server.get(user.id, 'workout', 'w0-2')!.data).toBeNull()
  expect(workoutsOn(server, user.id)).toHaveLength(34)
  expect(trashed()).toEqual([])
  expect(await localRecords(page, user.id, 'workout')).toHaveLength(34)
  await bin.getByRole('button', {name: 'Закрыть'}).click()
  await expect(stat(totals, 'Тренировок')).toHaveText('34')
  await expect(page.getByRole('button', {name: /^Верх A 22 декабря/})).toBeVisible()     // возвращённая — в списке
})

test('тренировка в корзине: экран объясняет состояние и даёт восстановить', async ({page, server, signedIn}) => {
  const user = await signedIn(seedDiary)
  await openPath(page, '/workout/w0-2')
  await page.getByRole('button', {name: 'В корзину'}).click()
  await openPath(page, '/workout/w0-2')
  await expect(page.getByText('в корзине', {exact: true})).toBeVisible()
  await expect(page.getByRole('button', {name: 'Изменить', exact: true})).toHaveCount(0)
  await expect(page.getByRole('button', {name: 'Повторить тренировку'})).toHaveCount(0)
  await page.getByRole('button', {name: 'Восстановить'}).click()
  await expect(page.getByRole('button', {name: 'Повторить тренировку'})).toBeVisible()
  await synced(page)
  expect((server.get(user.id, 'workout', 'w0-2')!.data as WorkoutData).trashedAt).toBeUndefined()
})

test('история: группы по месяцам и фильтр по программе', async ({page, signedIn}) => {
  await signedIn(seedWithFree)
  await openHistory(page)
  // Независимый подсчёт по тем же датам, что в исходных данных.
  const dates = [day(1), ...Array.from({length: 12}, (_, week) => [7, 5, 3].map(back => day(week * 7 + back))).flat()]
  const perMonth = new Map<string, number>()
  for (const date of dates) perMonth.set(date.slice(0, 7), (perMonth.get(date.slice(0, 7)) || 0) + 1)
  expect([...perMonth.keys()].sort()).toEqual(['2026-10', '2026-11', '2026-12'])

  const totals = page.getByLabel('Итого по списку')
  await expect(stat(totals, 'Тренировок')).toHaveText('37')
  for (const [label, month] of [['декабрь 2026', '2026-12'], ['ноябрь 2026', '2026-11'], ['октябрь 2026', '2026-10']] as const) {
    const section = page.getByRole('region', {name: label})
    await expect(section.getByRole('heading', {name: label})).toBeVisible()
    const count = perMonth.get(month)!
    await expect(section.locator('.stats-month .caption')).toContainText(new RegExp(`^${count} тренировок? ·|^${count} тренировк[аи] ·`))
  }
  // Сверху — самая свежая; длинная лента раскрывается кнопкой.
  await expect(page.getByRole('region', {name: 'декабрь 2026'}).locator('ul.list > li')).toHaveCount(perMonth.get('2026-12')!)
  await expect(page.getByRole('region', {name: 'декабрь 2026'}).locator('ul.list > li').first()).toContainText('Свободная тренировка')
  await expect(page.locator('section ul.list > li')).toHaveCount(30)
  await page.getByRole('button', {name: /Показать ещё · осталось 7/}).click()
  await expect(page.locator('section ul.list > li')).toHaveCount(37)

  const filter = page.getByLabel('Программа')
  await filter.selectOption({label: 'Без программы'})
  await expect(stat(totals, 'Тренировок')).toHaveText('1')
  await expect(page.locator('section ul.list > li')).toHaveCount(1)
  await expect(stat(totals, 'Тоннаж')).toHaveText(/^500\s*кг$/)        // 50 × 10
  await filter.selectOption({label: 'Верх / Ноги / Верх'})
  await expect(stat(totals, 'Тренировок')).toHaveText('36')
  await expect(page.getByRole('region', {name: 'декабрь 2026'}).locator('ul.list > li').first()).toContainText('Верх B')
  await filter.selectOption({label: 'Все тренировки'})
  await expect(stat(totals, 'Тренировок')).toHaveText('37')
})

test('календарь: тренировка задним числом записывается на выбранный день', async ({page, server, signedIn}) => {
  const user = await signedIn(seedDiary)
  await openHistory(page)
  await page.getByRole('group', {name: 'Вид'}).getByRole('button', {name: 'Календарь'}).click()
  await expect(page).toHaveURL(/#\/history\?view=calendar$/)
  const calendar = page.getByRole('region', {name: 'Календарь'})
  await expect(calendar.getByRole('heading', {name: 'декабрь 2026'})).toBeVisible()
  await expect(calendar.getByRole('button', {name: '26 декабря, тренировка выполнена'})).toBeVisible()
  await calendar.getByRole('button', {name: '27 декабря', exact: true}).click()
  const selected = page.getByRole('region', {name: 'Выбранный день'})
  await expect(selected.getByRole('heading')).toHaveText('воскресенье, 27 декабря')
  await expect(selected).toContainText('В этот день тренировок не было')
  await selected.getByRole('button', {name: 'Записать тренировку'}).click()
  await page.getByRole('dialog', {name: 'Тренировка на 27 декабря'}).getByRole('button', {name: /^Ноги/}).click()
  await expect(page).toHaveURL(/#\/live$/)
  await expect(page.getByRole('heading', {name: 'Приседания'})).toBeVisible()
  await logSet(page)
  await synced(page)
  expect(draftOn(server, user.id)).toMatchObject({date: '2026-12-27', planId: 'base', dayId: 'd1', name: 'Ноги'})
  await page.getByRole('button', {name: 'Действия с упражнением'}).click()
  await page.getByRole('dialog', {name: 'Приседания'}).getByRole('button', {name: /Завершить тренировку/}).click()
  await page.getByRole('dialog', {name: 'Завершить тренировку?'}).getByRole('button', {name: 'Завершить'}).click()
  await expect(page.getByText(/воскресенье, 27 декабря · Ноги/)).toBeVisible()
  await page.getByRole('button', {name: 'Готово', exact: true}).click()
  await synced(page)
  const saved = workoutsOn(server, user.id).find(w => w.date === '2026-12-27')!
  expect(saved.finished).toBe(true)
  expect(saved.items).toHaveLength(1)
  // В календаре день стал выполненным.
  await openPath(page, '/history?view=calendar')
  await expect(page.getByRole('region', {name: 'Календарь'}).getByRole('button', {name: '27 декабря, тренировка выполнена'})).toBeVisible()
})

test('календарь: запланировать день программы, перенести, снять; напоминание .ics', async ({page, server, signedIn}) => {
  const user = await signedIn(seedDiary)
  const planned = () => prefOn<{planned?: Planned}>(server, user.id, 'calendar').planned || {}
  await openPath(page, '/history?view=calendar')
  const calendar = page.getByRole('region', {name: 'Календарь'})
  const selected = page.getByRole('region', {name: 'Выбранный день'})
  await calendar.getByRole('button', {name: '30 декабря', exact: true}).click()
  await expect(selected).toContainText('На этот день ничего не запланировано')
  await expect(selected.getByRole('button', {name: /Начать тренировку|Записать тренировку/})).toHaveCount(0)   // будущее не начать
  await selected.getByRole('button', {name: 'Запланировать'}).click()
  await page.getByRole('dialog', {name: 'Запланировать на 30 декабря'}).getByRole('button', {name: /^Ноги/}).click()
  await expect(selected.locator('li').filter({hasText: 'Ноги'})).toContainText('в плане')
  await expect(calendar.getByRole('button', {name: '30 декабря, запланировано'})).toBeVisible()
  await synced(page)
  expect(planned()).toEqual({'2026-12-30': [{plan: 'base', day: 'd1'}]})

  // Перенос на следующий день.
  await selected.getByRole('button', {name: 'Действия: Ноги'}).click()
  await page.getByRole('dialog', {name: 'Ноги'}).getByRole('button', {name: 'Перенести на другую дату'}).click()
  const move = page.getByRole('dialog', {name: 'Перенести тренировку'})
  await expect(move.getByLabel('Новая дата')).toHaveValue('2026-12-31')
  await move.getByLabel('Новая дата').fill('2026-12-28')              // прошлое планировать нельзя
  await expect(move.getByRole('button', {name: 'Выбери дату'})).toBeDisabled()
  await move.getByLabel('Новая дата').fill('2026-12-31')
  await move.getByRole('button', {name: 'Перенести на 31 декабря'}).click()
  await expect(selected.getByRole('heading')).toHaveText('четверг, 31 декабря')
  await expect(selected.locator('li').filter({hasText: 'Ноги'})).toHaveCount(1)
  await synced(page)
  expect(planned()).toEqual({'2026-12-31': [{plan: 'base', day: 'd1'}]})

  // Напоминание: файл календаря с событием и сигналом.
  await selected.getByRole('button', {name: 'Действия: Ноги'}).click()
  await page.getByRole('dialog', {name: 'Ноги'}).getByRole('button', {name: /Напоминание в календарь/}).click()
  const reminder = page.getByRole('dialog', {name: 'Напоминание в календарь'})
  await reminder.getByLabel('Время начала').fill('07:30')
  const [download] = await Promise.all([page.waitForEvent('download'), reminder.getByRole('button', {name: 'Скачать файл .ics'}).click()])
  expect(download.suggestedFilename()).toBe('gym-2026-12-31.ics')
  const ics = await readFile(await download.path(), 'utf8')
  expect(ics).toContain('BEGIN:VCALENDAR')
  expect(ics).toContain('BEGIN:VEVENT')
  expect(ics).toContain('DTSTART:20261231T073000')
  expect(ics).toContain('DURATION:PT1H')
  expect(ics).toMatch(/SUMMARY:Тренировка · Верх \/ Ноги \/ Верх · Ноги/)
  expect(ics).toContain('BEGIN:VALARM')
  expect(ics).toContain('TRIGGER:-PT30M')
  expect(ics).toContain('END:VALARM')
  expect(ics.trimEnd().endsWith('END:VCALENDAR')).toBe(true)
  expect(ics.split('\r\n').length).toBeGreaterThan(10)                // строки разделены CRLF, как требует формат

  // Снять с плана — и вернуть обратно кнопкой в уведомлении.
  await selected.getByRole('button', {name: 'Действия: Ноги'}).click()
  await page.getByRole('dialog', {name: 'Ноги'}).getByRole('button', {name: 'Снять с плана'}).click()
  await synced(page)
  expect(planned()).toEqual({})
  await page.getByRole('status').getByRole('button', {name: 'Вернуть'}).click()
  await synced(page)
  expect(planned()).toEqual({'2026-12-31': [{plan: 'base', day: 'd1'}]})
})

test('запланированное на сегодня предлагается на главной вместо дня по расписанию', async ({page, server, signedIn}) => {
  const user = await signedIn(seedDiary)
  const main = page.getByRole('region', {name: 'Тренировка дня'})
  await expect(main.getByRole('heading', {name: 'Верх A'})).toBeVisible()   // вторник по расписанию
  await main.page().getByRole('button', {name: 'Календарь'}).click()
  await expect(page).toHaveURL(/#\/history\?view=calendar$/)
  const selected = page.getByRole('region', {name: 'Выбранный день'})
  await expect(selected.getByRole('heading')).toHaveText('вторник, 29 декабря')
  await selected.getByRole('button', {name: 'Запланировать'}).click()
  await page.getByRole('dialog', {name: 'Запланировать на 29 декабря'}).getByRole('button', {name: /^Верх B/}).click()
  await synced(page)
  expect(prefOn<{planned?: Planned}>(server, user.id, 'calendar').planned).toEqual({'2026-12-29': [{plan: 'base', day: 'd2'}]})
  await openTab(page, 'Сегодня')
  await expect(main.getByRole('heading', {name: 'Верх B'})).toBeVisible()
})
