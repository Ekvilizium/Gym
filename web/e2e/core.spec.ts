// Главный сценарий: вход → тренировка → запись подходов → отдых → восстановление после перезагрузки.
import {seedDiary, seedPlan} from './data'
import {expect, localRecords, synced, test} from './fixtures'

test('гость видит экран входа и входит через Google @smoke', async ({page, server}) => {
  await page.goto('/')
  await expect(page.getByRole('heading', {level: 1})).toBeVisible()
  await page.locator('[data-test=google]').click()
  await expect(page.locator('html[data-sync]')).toBeAttached()
  expect(server.users.has('alex@example.com')).toBe(true)
})

test('приложение с экрана «Домой» входит переадресацией: кнопка настроена на возврат через сервер', async ({page, server: _server}) => {
  await page.addInitScript(() => { Object.defineProperty(navigator, 'standalone', {value: true}) })
  await page.goto('/')
  await expect(page.locator('[data-test=google]')).toBeVisible()
  const options = await page.evaluate(() => (window as unknown as {__gis: {ux_mode?: string; login_uri?: string}}).__gis)
  expect(options.ux_mode).toBe('redirect')
  expect(options.login_uri).toBe(new URL('/api/google/redirect', page.url()).href)
})

test('в браузере вход остаётся всплывающим окном', async ({page, server: _server}) => {
  await page.goto('/')
  await expect(page.locator('[data-test=google]')).toBeVisible()
  expect(await page.evaluate(() => (window as unknown as {__gis: {ux_mode?: string}}).__gis.ux_mode)).toBeUndefined()
})

test('возврат от Google переадресацией завершает вход, метка из адреса убирается', async ({page, server}) => {
  server.pending = JSON.stringify({sub: 'sub-alex@example.com', email: 'alex@example.com', nonce: 'nonce-1'})
  await page.goto('/?signin=1')
  await expect(page.locator('html[data-sync]')).toBeAttached()
  expect(new URL(page.url()).search).toBe('')
  expect(server.sessions.size).toBe(1)
  await page.reload()                                                 // перезагрузка не повторяет подтверждение
  await expect(page.locator('html[data-sync]')).toBeAttached()
})

test('неудачный возврат от Google показывает причину и оставляет экран входа', async ({page, server}) => {
  await page.goto('/?signin=1')                                       // у сервера нет отложенного токена
  await expect(page.getByRole('alert')).toContainText('Google не подтвердил вход')
  await page.goto('/?signin=failed')
  await expect(page.getByRole('alert')).toContainText('Google не подтвердил вход')
  expect(server.sessions.size).toBe(0)
})

test('сессия не подменяется: чужой nonce отклоняется', async ({page, server}) => {
  await page.addInitScript(() => { Object.defineProperty(window, '__gis', {set(v) { v.nonce = 'forged'; Object.defineProperty(window, '__gis', {value: v, writable: true}) }, configurable: true}) })
  await page.goto('/')
  await page.locator('[data-test=google]').click()
  await expect(page.getByRole('alert')).toBeVisible()
  expect(server.sessions.size).toBe(0)
})

test('подход записывается в два касания и сразу сохраняется на устройстве @smoke', async ({page, server, signedIn}) => {
  const user = await signedIn(seedDiary)
  await page.getByRole('region', {name: 'Тренировка дня'}).getByRole('button', {name: 'Начать тренировку'}).click()
  await expect(page.getByRole('heading', {name: 'Жим штанги лёжа'})).toBeVisible()
  // Вес и повторы подставлены из прошлой тренировки — ничего вводить не нужно.
  await page.getByRole('button', {name: 'Записать подход'}).click()
  await expect(page.getByText('1 из 14 подходов')).toBeVisible()
  await expect(page.locator('.rest')).toBeVisible()                  // отдых пошёл сам
  const local = await localRecords(page, user.id, 'workout')
  const draft = local.find(record => !(record.data as {finished?: boolean}).finished)!
  expect((draft.data as {items: {sets: {done?: boolean}[]}[]}).items[0].sets[0].done).toBe(true)
  await synced(page)
  expect(server.list(user.id, 'workout').some(row => !(row.data as {finished?: boolean}).finished)).toBe(true)
})

test('вес меняется шагом и цифровой клавиатурой', async ({page, signedIn}) => {
  await signedIn(seedDiary)
  await page.getByRole('region', {name: 'Тренировка дня'}).getByRole('button', {name: 'Начать тренировку'}).click()
  const weight = page.getByRole('button', {name: /^Вес: .*Изменить/})
  const before = (await weight.textContent())!
  await page.getByRole('button', {name: /Вес: плюс/}).click()
  await expect(weight).not.toHaveText(before)
  await weight.click()
  const pad = page.getByRole('dialog')
  for (const key of ['1', '0', '2', 'Запятая', '5']) await pad.getByRole('button', {name: key, exact: true}).click()
  await pad.getByRole('button', {name: /Готово|Сохранить/}).click()
  await expect(weight).toHaveAccessibleName(/^Вес: 102,5 кг\s*\. Изменить$/)
})

test('перезагрузка посреди тренировки ничего не теряет', async ({page, signedIn}) => {
  await signedIn(seedDiary)
  await page.getByRole('region', {name: 'Тренировка дня'}).getByRole('button', {name: 'Начать тренировку'}).click()
  await page.getByRole('button', {name: 'Записать подход'}).click()
  await page.getByRole('button', {name: 'Записать подход'}).click()
  await expect(page.getByText('2 из 14 подходов')).toBeVisible()
  await page.reload()
  await expect(page.getByText('2 из 14 подходов')).toBeVisible()      // вернулись в тот же режим
  await expect(page.getByRole('heading', {name: 'Жим штанги лёжа'})).toBeVisible()
  await expect(page.locator('.rest')).toBeVisible()                  // таймер отдыха пережил перезагрузку
})

test('записанный подход можно отменить', async ({page, signedIn}) => {
  await signedIn(seedDiary)
  await page.getByRole('region', {name: 'Тренировка дня'}).getByRole('button', {name: 'Начать тренировку'}).click()
  await page.getByRole('button', {name: 'Записать подход'}).click()
  await page.getByRole('button', {name: 'Отменить'}).click()
  await expect(page.getByText('0 из 14 подходов')).toBeVisible()
})

test('новый пользователь без программы получает понятный первый шаг', async ({page, signedIn}) => {
  await signedIn()
  await expect(page.getByRole('link', {name: /программ/i}).or(page.getByRole('button', {name: /программ/i})).first()).toBeVisible()
  await expect(page.getByRole('button', {name: /Свободная тренировка|Начать без программы/}).first()).toBeVisible()
})

test('свёрнутая тренировка видна на главной и продолжается', async ({page, signedIn}) => {
  await signedIn(seedPlan)
  await page.getByRole('region', {name: 'Тренировка дня'}).getByRole('button', {name: 'Начать тренировку'}).click()
  await page.getByRole('button', {name: 'Свернуть тренировку'}).click()
  await page.getByRole('button', {name: /Продолжить/}).first().click()
  await expect(page.getByRole('button', {name: 'Записать подход'})).toBeVisible()
})

test('системная кнопка «Назад» не выбрасывает из приложения', async ({page, signedIn}) => {
  await signedIn(seedDiary)
  await page.getByRole('link', {name: 'Прогресс'}).or(page.getByRole('button', {name: 'Прогресс'})).first().click()
  await expect(page).toHaveURL(/#\/progress/)
  await page.goBack()
  await expect(page).toHaveURL(/\/(#\/?)?$/)
  await expect(page.getByRole('button', {name: /Начать тренировку/}).first()).toBeVisible()
})

test('кнопка «+» в навигации открывает выбор тренировки, а при начатой — возвращает к ней', async ({page, signedIn}) => {
  await signedIn(seedPlan)
  const plus = page.getByRole('navigation').getByRole('button', {name: /Начать тренировку|Продолжить тренировку|Тренировка/}).first()
  await plus.click()
  const chooser = page.getByRole('dialog', {name: 'Выбор тренировки'})
  await expect(chooser).toBeVisible()
  await chooser.getByRole('button', {name: /^Начать/}).click()
  await expect(page.getByRole('button', {name: 'Записать подход'})).toBeVisible()
  await page.getByRole('button', {name: 'Свернуть тренировку'}).click()
  await plus.click()
  await expect(page.getByRole('button', {name: 'Записать подход'})).toBeVisible()
})
