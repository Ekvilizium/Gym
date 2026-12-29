// Настройки: тема, отдых, цель недели, порядок тренировок, залы.
import {seedPlan} from './data'
import {expect, synced, test} from './fixtures'
import {enterNumber, localOne, open, remote} from './helpers-account'

test('тема меняет оформление, переживает перезагрузку и синхронизируется', async ({page, server, signedIn}) => {
  const user = await signedIn(seedPlan)
  await open(page, '/settings')
  const theme = page.getByRole('group', {name: 'Тема'})
  await expect(theme.getByRole('button', {name: 'Как в системе'})).toHaveAttribute('aria-pressed', 'true')
  await expect(page.locator('html')).not.toHaveAttribute('data-theme', /.+/)
  const light = await page.evaluate(() => getComputedStyle(document.body).backgroundColor)

  await theme.getByRole('button', {name: 'Тёмная'}).click()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  expect(await page.evaluate(() => getComputedStyle(document.body).backgroundColor)).not.toBe(light)
  await synced(page)
  expect(remote(server, user.id, 'pref', 'appearance')).toEqual({theme: 'dark'})

  await page.reload()
  // Тема применена до загрузки дневника — без вспышки светлого экрана.
  expect(await page.evaluate(() => document.documentElement.dataset.theme)).toBe('dark')
  await expect(page.getByRole('group', {name: 'Тема'}).getByRole('button', {name: 'Тёмная'})).toHaveAttribute('aria-pressed', 'true')

  await page.getByRole('group', {name: 'Тема'}).getByRole('button', {name: 'Светлая'}).click()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')
  await page.getByRole('group', {name: 'Тема'}).getByRole('button', {name: 'Как в системе'}).click()
  await expect(page.locator('html')).not.toHaveAttribute('data-theme', /.+/)
  expect(await page.evaluate(() => localStorage.getItem('gym4:theme'))).toBeNull()
  await synced(page)
  expect(remote(server, user.id, 'pref', 'appearance')).toEqual({theme: 'auto'})
})

test('тема, выбранная на другом устройстве, применяется здесь', async ({page, server, signedIn}) => {
  const user = await signedIn(seedPlan)
  server.put(user.id, 'pref', 'appearance', {theme: 'dark'})
  await page.evaluate(() => window.dispatchEvent(new Event('online')))
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark', {timeout: 20_000})
})

test('отдых по умолчанию, цель недели и переключатели', async ({page, server, signedIn}) => {
  const user = await signedIn(seedPlan)
  await open(page, '/settings')
  const training = page.getByRole('region', {name: 'Тренировка'})
  await expect(training.getByRole('button', {name: '90 с', exact: true})).toHaveAttribute('aria-pressed', 'true')
  await training.getByRole('button', {name: '120 с', exact: true}).click()
  await expect(training.getByRole('button', {name: '120 с', exact: true})).toHaveAttribute('aria-pressed', 'true')
  expect((await localOne(page, user.id, 'pref', 'training'))!.rest).toBe(120)

  // Своё значение с клавиатуры; за пределами 10–300 секунд оно ограничивается.
  await enterNumber(page, training, 'Отдых между подходами', '75')
  await expect(training.getByRole('button', {name: /^Отдых между подходами/})).toContainText('75')
  await enterNumber(page, training, 'Отдых между подходами', '900')
  await expect(training.getByRole('button', {name: /^Отдых между подходами/})).toContainText('300')

  const goal = training.getByRole('group', {name: 'Цель тренировок за 7 дней'})
  await expect(goal).toContainText('3')
  await goal.getByRole('button', {name: 'Больше'}).click()
  await goal.getByRole('button', {name: 'Больше'}).click()
  await goal.getByRole('button', {name: 'Меньше'}).click()
  await expect(goal).toContainText('4')

  const signal = training.getByRole('switch', {name: 'Сигнал в конце отдыха'})
  await expect(signal).toHaveAttribute('aria-checked', 'true')
  await signal.click()
  await expect(signal).toHaveAttribute('aria-checked', 'false')

  await synced(page)
  expect(remote(server, user.id, 'pref', 'training')).toEqual({activePlan: 'base', rest: 300, goal: 4, signal: false})

  // Цель видна на главном экране.
  await open(page, '/')
  await expect(page.getByText('/4', {exact: true})).toBeVisible()
})

test('порядок тренировок выбирается и сохраняется', async ({page, server, signedIn}) => {
  const user = await signedIn(seedPlan)
  await open(page, '/settings')
  const modes = page.getByRole('radiogroup', {name: 'Как выбирать день программы'})
  await expect(modes.getByRole('radio', {name: /По дням недели с пропуском/})).toHaveAttribute('aria-checked', 'true')
  await modes.getByRole('radio', {name: /По кругу/}).click()
  await expect(modes.getByRole('radio', {name: /По кругу/})).toHaveAttribute('aria-checked', 'true')
  await expect(modes.getByRole('radio', {checked: true})).toHaveCount(1)
  await synced(page)
  expect(remote(server, user.id, 'pref', 'training')!.mode).toBe('cycle')
  await page.reload()
  await expect(page.getByRole('radio', {name: /По кругу/})).toHaveAttribute('aria-checked', 'true')
})

test('залы: добавить, изменить, выбрать, удалить; последний удалить нельзя', async ({page, server, signedIn}) => {
  const user = await signedIn(seedPlan)
  await open(page, '/settings')
  const gyms = page.getByRole('region', {name: 'Залы'})
  await expect(gyms.getByRole('listitem')).toHaveCount(1)

  // Единственный зал удалить нельзя.
  await gyms.getByRole('button', {name: /^Изменить зал/}).click()
  let sheet = page.getByRole('dialog', {name: 'Зал', exact: true})
  await expect(sheet.getByRole('button', {name: 'Удалить зал'})).toBeDisabled()
  await expect(sheet.getByText('Единственный зал удалить нельзя')).toBeVisible()
  await sheet.getByRole('button', {name: 'Закрыть'}).click()

  // Добавление.
  await gyms.getByRole('button', {name: 'Добавить зал'}).click()
  sheet = page.getByRole('dialog', {name: 'Новый зал'})
  await sheet.getByLabel('Название').fill('Зал у дома')
  await enterNumber(page, sheet, 'Вес грифа', '15')
  await sheet.getByRole('group', {name: 'Доступные блины'}).getByRole('button', {name: '25 кг', exact: true}).click()   // блинов по 25 там нет
  await sheet.getByRole('button', {name: 'Добавить зал'}).click()
  await expect(gyms.getByRole('listitem')).toHaveCount(2)
  await synced(page)
  let saved = remote(server, user.id, 'pref', 'gyms')!
  expect(saved.list).toHaveLength(2)
  expect(saved.list[1]).toMatchObject({name: 'Зал у дома', bar: 15})
  expect(saved.list[1].plates).not.toContain(25)
  expect(saved.current).toBe(0)

  // Выбор текущего.
  await gyms.getByRole('listitem').filter({hasText: 'Зал у дома'}).getByRole('button', {name: 'Выбрать'}).click()
  await expect(gyms.getByRole('listitem').filter({hasText: 'Зал у дома'}).getByText('текущий')).toBeVisible()
  expect((await localOne(page, user.id, 'pref', 'gyms'))!.current).toBe(1)

  // Правка.
  await gyms.getByRole('button', {name: 'Изменить зал: Зал у дома'}).click()
  sheet = page.getByRole('dialog', {name: 'Зал', exact: true})
  await sheet.getByLabel('Название').fill('Подвал')
  await sheet.getByLabel('Не предлагать в заменах').fill('смит, гакк')
  await sheet.getByRole('button', {name: 'Сохранить зал'}).click()
  await expect(gyms.getByRole('button', {name: 'Изменить зал: Подвал'})).toBeVisible()
  await synced(page)
  saved = remote(server, user.id, 'pref', 'gyms')!
  expect(saved.list[1]).toMatchObject({name: 'Подвал', bar: 15, excluded: 'смит, гакк'})
  expect(saved.current).toBe(1)

  // Удаление текущего зала: текущим становится оставшийся.
  await gyms.getByRole('button', {name: 'Изменить зал: Подвал'}).click()
  await sheet.getByRole('button', {name: 'Удалить зал'}).click()
  const confirm = page.getByRole('dialog', {name: 'Удалить зал «Подвал»?'})
  await confirm.getByRole('button', {name: 'Удалить зал'}).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(gyms.getByRole('listitem')).toHaveCount(1)
  await expect(gyms.getByText('текущий', {exact: true})).toBeVisible()
  await synced(page)
  saved = remote(server, user.id, 'pref', 'gyms')!
  expect(saved.list).toHaveLength(1)
  expect(saved.list[0].name).not.toBe('Подвал')
  expect(saved.current).toBe(0)
})

test('уведомление в конце отдыха: в Safari на iPhone — подсказка об установке, с поддержкой — переключатель', async ({page, signedIn, browserName}) => {
  // Безголовый Chromium всегда отвечает «запрещено»; для проверки переключателя разрешение ещё не спрошено.
  if (browserName === 'chromium') await page.addInitScript(() => { Object.defineProperty(Notification, 'permission', {get: () => 'default'}) })
  await signedIn(seedPlan)
  await open(page, '/settings')
  const row = page.locator('.item, .row, li, div').filter({hasText: /^Уведомление в конце отдыха/}).last()
  await expect(row).toBeVisible()
  if (browserName === 'webkit') {
    // Движок Safari вне установленного приложения уведомлений не даёт: объясняем, что сделать.
    await expect(row).toContainText('с экрана «Домой»')
    await expect(page.getByRole('switch', {name: 'Уведомление в конце отдыха'})).toHaveCount(0)
  } else {
    await expect(page.getByRole('switch', {name: 'Уведомление в конце отдыха'})).toHaveAttribute('aria-checked', 'false')
  }
})

test('отчёт об обновлении открывается из настроек: 15 пунктов, снимки до и после', async ({page, signedIn}) => {
  await signedIn(seedPlan)
  await open(page, '/settings')
  await page.getByRole('button', {name: /Отчёт об обновлении/}).click()
  const sheet = page.getByRole('dialog', {name: 'Отчёт об обновлении'})
  await expect(sheet.locator('.report-list > li')).toHaveCount(15)
  await sheet.getByRole('button', {name: /Снимки до и после/}).click()
  const after = sheet.getByRole('img', {name: 'Экран «Сегодня» в версии 30'})
  await expect(after).toBeVisible()
  await expect.poll(() => after.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth)).toBe(360)
  await sheet.getByRole('group', {name: 'Экран для сравнения'}).getByRole('button', {name: 'Прогресс'}).click()
  await expect(sheet.getByRole('img', {name: 'Экран «Прогресс» в версии 29'})).toBeVisible()
  // Ничего не вылезает за ширину листа
  expect(await sheet.evaluate(node => { const body = node.querySelector('.report-list')!; return body.scrollWidth <= body.clientWidth })).toBe(true)
  await sheet.getByRole('button', {name: 'Понятно'}).click()
  await expect(sheet).toHaveCount(0)
})
