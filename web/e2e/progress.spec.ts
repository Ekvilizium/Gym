// Прогресс, статистика упражнения, подсказки и карта нагрузки по мышцам.
import type {Locator, Page} from '@playwright/test'
import {day, seedDiary} from './data'
import {expect, synced, test} from './fixtures'
import type {FakeServer} from './server'
import {catalog, openTab, prefOn, tonnage, toNumber, workoutsOn} from './helpers-training'

const stat = (scope: Locator | Page, label: string | RegExp) => scope.locator('.stat').filter({hasText: label}).locator('.stat-value')
/** Тоннаж так, как его показывает интерфейс: до 10 т — килограммы, дальше — тонны с одним знаком. */
const shownVolume = (kg: number) => (kg >= 10000 ? Math.round(kg / 100) / 10 : Math.round(kg))

/** Доступное имя строки карты мышц строится из видимого текста: «Грудь 7 . Открыть подробности». */
const rowName = (label: string) => {
  const [group, rest] = label.split(': ')
  const value = rest.replace(/\. Открыть подробности$/, '')
  const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return new RegExp('^' + escape(group) + '\\s*' + escape(value) + '\\s*\\. Открыть подробности$')
}

test('прогресс: переключение периода меняет итоговые числа', async ({page, server, signedIn}) => {
  const user = await signedIn(seedDiary)
  await openTab(page, 'Прогресс')
  const workouts = workoutsOn(server, user.id)
  // Ожидаемые числа считаются по данным сервера независимо от приложения: период — N дней, включая сегодня.
  const expected = (days: number) => {
    const list = workouts.filter(w => !days || w.date >= day(days - 1))
    return {count: list.length, sets: list.reduce((n, w) => n + w.items.reduce((m, item) => m + item.sets.length, 0), 0), volume: list.reduce((n, w) => n + tonnage(w), 0)}
  }
  const period = page.getByRole('group', {name: 'Период'})
  const seen: string[] = []
  for (const [label, days, title] of [['30 дней', 30, 'Итоги за 30 дней'], ['7 дней', 7, 'Итоги за 7 дней'], ['90 дней', 90, 'Итоги за 90 дней'], ['Всё', 0, 'Итоги за всё время']] as const) {
    await period.getByRole('button', {name: label, exact: true}).click()
    const totals = page.getByRole('region', {name: title})
    const want = expected(days)
    await expect(stat(totals, 'Тренировки')).toHaveText(String(want.count))
    await expect(stat(totals, 'Подходы')).toHaveText(new RegExp(`^${String(want.sets).replace(/\B(?=(\d{3})+$)/g, '\\s?')}$`))
    expect(toNumber(await stat(totals, 'Тоннаж').textContent())).toBe(shownVolume(want.volume))
    seen.push(await totals.locator('.stats').innerText())
  }
  expect(expected(7).count).toBe(2)
  expect(expected(30).count).toBe(12)
  expect(expected(0).count).toBe(36)
  expect(new Set(seen.slice(0, 3)).size).toBe(3)                      // 7, 30 и 90 дней дают разные числа
})

test('прогресс: из «Рабочих весов» в статистику упражнения; показатель меняет график', async ({page, server, signedIn}) => {
  const user = await signedIn(seedDiary)
  await openTab(page, 'Прогресс')
  await page.getByRole('button', {name: /^Жим штанги лёжа 4 раза за 30 дней/}).click()
  await expect(page).toHaveURL(/#\/exercise\/Barbell_Bench_Press_-_Medium_Grip$/)
  await expect(page.getByRole('heading', {level: 1, name: 'Жим штанги лёжа'})).toBeVisible()

  const history = workoutsOn(server, user.id).flatMap(w => w.items.filter(item => item.exerciseId === 'Barbell_Bench_Press_-_Medium_Grip'))
  const best = Math.max(...history.flatMap(item => item.sets.map(set => set.weight || 0)))
  const lowest = Math.min(...history.map(item => Math.max(...item.sets.map(set => set.weight || 0))))
  const numbers = page.getByRole('region', {name: 'Ключевые числа'})
  expect(toNumber(await stat(numbers, /Лучший вес/).textContent())).toBe(best)
  await expect(stat(numbers, 'Подходов')).toHaveText(String(history.reduce((n, item) => n + item.sets.length, 0)))
  await expect(stat(numbers, /Выполнений/)).toHaveText('12')

  const panel = page.getByRole('region', {name: 'График'})
  const chart = panel.getByRole('img')
  const kg = (n: number) => String(n).replace('.', ',')
  await expect(chart).toHaveAttribute('aria-label', `График: 12 точек, от ${kg(lowest)} до ${kg(best)} кг`)
  const metric = panel.getByRole('group', {name: 'Показатель'})
  await metric.getByRole('button', {name: 'Повторы'}).click()
  await expect(metric.getByRole('button', {name: 'Повторы'})).toHaveAttribute('aria-pressed', 'true')
  await expect(chart).toHaveAttribute('aria-label', /^График: 12 точек, от 7 до 8 повт\.$/)
  await metric.getByRole('button', {name: 'Максимум'}).click()
  await expect(chart).toHaveAttribute('aria-label', /^График: 12 точек, от [\d,]+ до [\d,]+ кг$/)
  await expect(chart).not.toHaveAttribute('aria-label', `График: 12 точек, от ${kg(lowest)} до ${kg(best)} кг`)
  await expect(panel.getByText(/оценка по формуле Эпли/)).toBeVisible()
  await metric.getByRole('button', {name: 'Тоннаж'}).click()
  await expect(panel.getByText(/оценка по формуле Эпли/)).toHaveCount(0)
  await expect(panel.getByText(/^За период:/)).toContainText('12 тренировок')

  // Период графика сужает и точки, и список выполнений. 3 месяца назад от 29 декабря — все 12 недель ещё внутри.
  await panel.getByRole('group', {name: 'Период'}).getByRole('button', {name: '3 мес'}).click()
  const runs = page.getByRole('region', {name: 'Все выполнения'})
  await expect(runs).toContainText('12 из 12')
  await expect(runs.locator('ul > li')).toHaveCount(8)                // длинный список — порциями
  await runs.getByRole('button', {name: /Показать ещё · осталось 4/}).click()
  await expect(runs.locator('ul > li')).toHaveCount(12)
  await runs.locator('ul > li').first().getByRole('button').click()
  await expect(page).toHaveURL(/#\/workout\/w0-0$/)                   // самое свежее выполнение — сверху
})

test('прогресс: рекорды и сравнение периодов', async ({page, signedIn}) => {
  await signedIn(seedDiary)
  await openTab(page, 'Прогресс')
  await page.getByRole('group', {name: 'Период'}).getByRole('button', {name: 'Всё', exact: true}).click()
  const records = page.locator('section').filter({has: page.getByRole('heading', {name: 'Рекорды'})})
  const rows = records.locator('ul.list > li')
  await expect(rows).toHaveCount(5)
  for (const row of await rows.all()) {
    await expect(row.locator('.tag.gold')).toHaveText(/^Рекорд (веса|силы|повторов|объёма)$/)
    await expect(row.locator('.stats-value')).toContainText(/[\d,]+ × \d+/)
  }
  const total = toNumber(await records.locator('.section-head .caption').textContent())
  expect(total).toBeGreaterThan(5)
  await records.getByRole('button', {name: new RegExp(`Показать ещё · осталось ${total - 5}`)}).click()
  await expect(rows).toHaveCount(Math.min(total, 15))

  await page.getByRole('button', {name: /^Сравнение периодов/}).click()
  const sheet = page.getByRole('dialog', {name: 'Сравнение периодов'})
  const cells = async (label: string) => (await sheet.getByRole('row', {name: new RegExp('^' + label + '(,| )')}).getByRole('cell').allInnerTexts()).slice(1).map(text => text.replace(/\s/g, ''))
  // Независимый подсчёт: тренировки на (неделя × 7 + 7/5/3) дней назад, 12 недель.
  const backs = Array.from({length: 12}, (_, week) => [7, 5, 3].map(back => week * 7 + back)).flat()
  const between = (from: number, to: number, list = backs) => list.filter(back => back >= from && back <= to).length
  // Период открывается тем же, что выбран на экране («Всё» → 30 дней).
  await sheet.getByRole('group', {name: 'Длина периодов'}).getByRole('button', {name: '30 дней'}).click()
  expect(await cells('Тренировки')).toEqual([String(between(0, 29)), String(between(30, 59)), '−' + (between(30, 59) - between(0, 29))])
  await sheet.getByRole('group', {name: 'Длина периодов'}).getByRole('button', {name: '7 дней'}).click()
  expect(await cells('Тренировки')).toEqual(['2', '3', '−1'])
  expect(await cells('Подходы')).toEqual(['20', '34', '−14'])          // Ноги 10 + Верх B 10 против полной недели
  // Фильтр по группе мышц: грудь тренируется только в «Верх A» (7 дней назад — это уже период Б).
  await sheet.getByLabel('Группа мышц').selectOption('Грудь')
  expect(await cells('Тренировки')).toEqual(['0', '1', '−1'])
  expect(await cells('Подходы')).toEqual(['0', '7', '−7'])             // жим 4 + наклонный жим 3
  await expect(sheet.getByRole('row', {name: /^Время в зале/})).toHaveCount(0)
  // Свои даты: перепутанные границы — понятная ошибка вместо таблицы.
  await sheet.getByRole('group', {name: 'Длина периодов'}).getByRole('button', {name: 'Свои даты'}).click()
  await sheet.getByLabel('Период А: с').fill('2026-12-29')
  await sheet.getByLabel('Период А: по').fill('2026-12-01')
  await expect(sheet.getByText('Начало периода позже его конца — поправь даты.')).toBeVisible()
  await expect(sheet.getByRole('table')).toHaveCount(0)
})

/** Дневник с тремя заведомыми поводами для подсказок: можно прибавить, плато, давно не выполнялось. */
const seedHints = (server: FakeServer, account: string) => {
  seedDiary(server, account)
  const sets = (weight: number, reps: number) => Array.from({length: 3}, () => ({done: true, weight, reps, rir: 2}))
  const put = (id: string, back: number, items: {exerciseId: string; name: string; reps: string; sets: unknown[]}[]) => {
    const start = Date.parse(day(back)) + 10 * 36e5
    server.put(account, 'workout', id, {date: day(back), name: 'Дополнительная', finished: true, source: 'free', startedAt: start, endedAt: start + 30 * 6e4,
      items: items.map((item, i) => ({id: id + i, ...item}))})
  }
  // Четыре раза подряд одно и то же: сгибания дошли до верха диапазона 8–10, жим гантелей стоит на 30 × 10 из 8–12.
  for (const [i, back] of [2, 9, 16, 23].entries()) put('extra' + i, back, [
    {exerciseId: 'Barbell_Curl', name: 'Подъём штанги на бицепс', reps: '8–10', sets: sets(40, 10)},
    {exerciseId: 'Dumbbell_Bench_Press', name: 'Жим гантелей лёжа', reps: '8–12', sets: sets(30, 10)},
  ])
  // Становая: три раза, последний — месяц назад.
  for (const [i, back] of [30, 37, 44].entries()) put('old' + i, back, [{exerciseId: 'Barbell_Deadlift', name: 'Становая тяга', reps: '5–8', sets: sets(120, 6)}])
}

test('на ровном дневнике подсказок нет — экран честно говорит, что проверять нечего', async ({page, signedIn}) => {
  await signedIn(seedDiary)
  await page.getByRole('button', {name: /^Что проверить/}).click()
  await expect(page.getByRole('heading', {name: 'Проверять нечего'})).toBeVisible()
  await expect(page.getByRole('heading', {name: /^(Можно прибавить|Результат снижается|Плато|Часто пропускается|Давно не выполнялось)$/})).toHaveCount(0)
})

test('подсказки «Что проверить»: прибавка, плато и давнее упражнение; ссылка ведёт к упражнению; цель недели сохраняется', async ({page, server, signedIn}) => {
  const user = await signedIn(seedHints)
  await page.getByRole('button', {name: /^Что проверить/}).click()
  await expect(page).toHaveURL(/#\/insights$/)
  await expect(page.getByRole('heading', {level: 1, name: 'Что проверить'})).toBeVisible()
  const group = (title: string) => page.locator('section').filter({has: page.getByRole('heading', {name: title, exact: true})})
  const raise = group('Можно прибавить').getByRole('button', {name: /^Подъём штанги на бицепс/})
  await expect(raise).toContainText('42,5 кг')                         // 40 кг + шаг 2,5
  await expect(group('Плато').getByRole('button', {name: /^Жим гантелей лёжа/})).toContainText('30 × 10')
  await expect(group('Давно не выполнялось').getByRole('button', {name: /^Становая тяга/})).toContainText('Последний раз — 29 ноября')
  await expect(page.getByRole('heading', {name: 'Проверять нечего'})).toHaveCount(0)
  await raise.click()
  await expect(page).toHaveURL(/#\/exercise\/Barbell_Curl$/)
  await expect(page.getByRole('heading', {level: 1, name: 'Подъём штанги на бицепс'})).toBeVisible()
  await expect(page.getByText('В следующий раз попробуй 42,5 кг')).toBeVisible()
  await expect(page.getByRole('region', {name: 'Все выполнения'}).locator('ul > li')).toHaveCount(4)

  await page.goBack()
  const goal = page.getByRole('region', {name: 'Цель недели'})
  // Неделя началась в понедельник 28-го: тренировок пока нет.
  await expect(goal).toContainText('0/3')
  await goal.getByRole('button', {name: 'Увеличить цель'}).click()
  await expect(goal).toContainText('0/4')
  await synced(page)
  expect(prefOn<{goal?: number; activePlan?: string}>(server, user.id, 'training')).toMatchObject({goal: 4, activePlan: 'base'})
})

test('карта нагрузки: период и режим меняют список групп, лист группы открывается', async ({page, server, signedIn}) => {
  const user = await signedIn(seedDiary)
  await openTab(page, 'Прогресс')
  await page.getByRole('button', {name: /^Нагрузка по мышцам/}).click()
  await expect(page.getByRole('heading', {level: 1, name: 'Карта нагрузки'})).toBeVisible()
  await expect(page.getByText('Не удалось открыть раздел')).toHaveCount(0)

  // Ожидание считается отдельно: рабочие подходы по основной группе упражнения из каталога.
  const primary = new Map(catalog().map(item => [item.id, item.primary]))
  const workouts = workoutsOn(server, user.id)
  const direct = (days: number) => {
    const out = new Map<string, number>()
    for (const w of workouts) if (w.date >= day(days - 1)) for (const item of w.items) out.set(primary.get(item.exerciseId)!, (out.get(primary.get(item.exerciseId)!) || 0) + item.sets.length)
    return out
  }
  const row = (group: string) => page.getByRole('button', {name: new RegExp(`^${group}(?![а-яё]).*Открыть подробности$`, 'i')})
  const value = async (group: string) => ((await row(group).textContent()) || '').replace(/\. Открыть подробности$/, '').slice(group.length).trim()
  const week = direct(7), month = direct(30)
  expect(week.get('Грудь')).toBeUndefined()                           // «Верх A» была 7 дней назад — вне периода
  for (const group of ['Грудь', 'Спина', 'Ноги', 'Плечи', 'Бицепс']) expect(await value(group), group + ' за 7 дней').toBe(String(week.get(group) || 0))
  const summary = page.getByRole('region', {name: 'Итоги периода'})
  await expect(stat(summary, 'Рабочих подходов')).toHaveText(String([...week.values()].reduce((a, b) => a + b, 0)))

  await page.getByRole('group', {name: 'Период'}).getByRole('button', {name: '30 дней'}).click()
  for (const group of ['Грудь', 'Спина', 'Ноги', 'Плечи', 'Бицепс']) await expect(row(group), group + ' за 30 дней').toHaveAccessibleName(rowName(`${group}: ${month.get(group) || 0}. Открыть подробности`))
  expect(month.get('Грудь')).toBeGreaterThan(0)
  await expect(stat(summary, 'Рабочих подходов')).toHaveText(String([...month.values()].reduce((a, b) => a + b, 0)))

  // Режимы.
  const modes = page.getByRole('group', {name: 'Режим карты'})
  await modes.getByRole('button', {name: 'Давность'}).click()
  await expect(row('Грудь')).toHaveAccessibleName(rowName('Грудь: 7 дн.. Открыть подробности'))
  await expect(row('Спина')).toHaveAccessibleName(rowName('Спина: 3 дн.. Открыть подробности'))
  await expect(row('Шея')).toHaveAccessibleName(rowName('Шея: —. Открыть подробности'))
  await modes.getByRole('button', {name: 'План'}).click()
  await expect(row('Грудь')).toHaveAccessibleName(rowName('Грудь: 7. Открыть подробности'))        // жим 4 + наклонный 3 за проход программы
  await modes.getByRole('button', {name: 'Рост'}).click()
  await expect(row('Грудь')).toHaveAccessibleName(/^Грудь\s*(\+|−)?\d+\s*\. Открыть подробности$/)
  await modes.getByRole('button', {name: 'Факт'}).click()

  // Лист группы.
  await row('Грудь').click()
  const sheet = page.getByRole('dialog', {name: 'Грудь'})
  await expect(sheet).toContainText('За период: 30 дней')
  await expect(stat(sheet, 'Рабочих подходов')).toHaveText(String(month.get('Грудь')))
  await expect(stat(sheet, 'Дней с последней нагрузки')).toHaveText('7')
  await expect(sheet.getByText('Жим штанги лёжа')).toBeVisible()
  await expect(sheet).toContainText('В активной программе на эту группу — 7 подходов за проход.')
  await sheet.getByRole('button', {name: 'Закрыть'}).click()
  await expect(sheet).toBeHidden()
})

test.describe('без WebGL', () => {
  test.beforeEach(async ({context}) => {
    await context.addInitScript(() => {
      const original = HTMLCanvasElement.prototype.getContext
      HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, type: string, ...rest: unknown[]) {
        if (/webgl/i.test(type)) return null
        return (original as (...args: unknown[]) => unknown).call(this, type, ...rest)
      } as typeof original
    })
  })

  test('карта нагрузки работает без 3D: сообщение и полный список групп', async ({page, signedIn}) => {
    const errors: string[] = []
    page.on('pageerror', error => errors.push(String(error)))
    await signedIn(seedDiary)
    await openTab(page, 'Прогресс')
    await page.getByRole('button', {name: /^Нагрузка по мышцам/}).click()
    await expect(page.getByRole('status').filter({hasText: 'На этом устройстве 3D недоступно. Все данные есть в списке групп.'})).toBeVisible()
    await expect(page.locator('canvas')).toHaveCount(0)
    await expect(page.getByText('Не удалось открыть раздел')).toHaveCount(0)
    const rows = page.getByRole('button', {name: /Открыть подробности$/})
    await expect(rows).toHaveCount(11)
    await expect(page.getByRole('button', {name: rowName('Ноги: 10. Открыть подробности')})).toBeVisible()
    await page.getByRole('group', {name: 'Период'}).getByRole('button', {name: 'Год'}).click()
    await expect(page.getByRole('button', {name: rowName('Ноги: 120. Открыть подробности')})).toBeVisible()
    await page.getByRole('group', {name: 'Режим карты'}).getByRole('button', {name: 'Косвенно'}).click()
    await expect(page.getByRole('button', {name: /^Ноги\s*\d+(,\d)?\s*\. Открыть подробности$/})).toBeVisible()
    await page.getByRole('button', {name: /^Спина(?![а-яё])/}).click()
    const sheet = page.getByRole('dialog', {name: 'Спина'})
    await expect(sheet.getByText('Горизонтальная тяга блока')).toBeVisible()
    expect(errors).toEqual([])
  })
})
