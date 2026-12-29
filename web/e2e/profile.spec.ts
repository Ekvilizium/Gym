// Профиль: состояние сохранения, устройства, выход, удаление аккаунта, «что нового» и подсказка установки.
import {seedDiary} from './data'
import {expect, localRecords, ORIGIN, synced, test} from './fixtures'
import {localOne, open, remote} from './helpers-account'
import type {FakeServer} from './server'

const setRelease = (release: number) => (server: FakeServer, account: string) => {
  [...server.users.values()].find(user => user.id === account)!.release = release
}

test('состояние сохранения описано словами и меняется, когда сервер недоступен', async ({page, server, signedIn}) => {
  const user = await signedIn(seedDiary)
  await open(page, '/profile')
  const account = page.getByRole('region', {name: 'Аккаунт'})
  await expect(account).toContainText('alex@example.com')
  await expect(account.getByRole('status')).toContainText('Всё сохранено')
  await expect(account.getByRole('status')).toContainText('Последняя синхронизация — сегодня в 18:30')

  server.mode = 'down'
  await page.getByLabel('Имя').fill('Александр')
  await page.getByLabel('Цель').focus()                                 // поле сохраняется при выходе из него
  await expect(account.getByRole('status')).toContainText('Сервер недоступен · не отправлено: 1', {timeout: 15_000})
  await expect(account).toContainText('Александр')
  expect((await localOne(page, user.id, 'pref', 'profile'))!.name).toBe('Александр')
  expect(remote(server, user.id, 'pref', 'profile')!.name).toBe('Алекс')

  server.mode = 'ok'
  await account.getByRole('button', {name: 'Синхронизировать сейчас'}).click()
  await expect(account.getByRole('status')).toContainText('Всё сохранено')
  expect(remote(server, user.id, 'pref', 'profile')).toEqual({name: 'Александр', height: 181, goal: 'Жим 100 кг'})
})

test('устройства: понятные названия, «Выйти на остальных» отзывает чужие сеансы', async ({page, server, signedIn, browser}) => {
  const user = await signedIn(seedDiary)
  const other = await browser.newContext()
  await server.login(other, 'alex@example.com', ORIGIN)
  const stranger = await browser.newContext()
  await server.login(stranger, 'maria@example.com', ORIGIN)             // чужой аккаунт не должен пострадать
  expect([...server.sessions.values()].filter(owner => owner === user.id)).toHaveLength(2)

  await open(page, '/profile')
  const devices = page.getByRole('region', {name: 'Устройства'})
  await expect(devices.getByRole('listitem')).toHaveCount(2)
  await expect(devices.getByRole('listitem').filter({hasText: 'это устройство'})).toHaveCount(1)
  await expect(devices.getByRole('listitem').first()).toContainText('iPhone')
  await expect(devices).not.toContainText('Mozilla')

  await devices.getByRole('button', {name: 'Выйти на остальных устройствах'}).click()
  await page.getByRole('dialog', {name: 'Выйти на остальных устройствах?'}).getByRole('button', {name: 'Выйти на остальных'}).click()
  await expect(devices.getByRole('listitem')).toHaveCount(1)
  await expect(devices.getByText('Аккаунт открыт только здесь.')).toBeVisible()
  await expect(devices.getByRole('button', {name: 'Выйти на остальных устройствах'})).toBeDisabled()
  expect([...server.sessions.values()].filter(owner => owner === user.id)).toHaveLength(1)
  expect(server.sessions.size).toBe(2)                                  // свой сеанс и сеанс другого аккаунта
  // Этот сеанс жив: запись уходит на сервер.
  await page.getByLabel('Имя').fill('Саша')
  await page.getByLabel('Цель').focus()
  await synced(page)
  expect(remote(server, user.id, 'pref', 'profile')!.name).toBe('Саша')
  await other.close(); await stranger.close()
})

test('выход без неотправленных изменений завершает сеанс на сервере', async ({page, server, signedIn}) => {
  const user = await signedIn(seedDiary)
  await open(page, '/profile')
  await page.getByRole('button', {name: 'Выйти', exact: true}).click()
  await expect(page.locator('[data-test=google]')).toBeVisible()
  expect(server.sessions.size).toBe(0)
  expect(await page.evaluate(() => localStorage.getItem('gym4:user'))).toBeNull()
  // Дневник остался на устройстве: следующий вход откроет его сразу.
  expect((await localRecords(page, user.id, 'workout')).length).toBe(36)
})

test('выход с неотправленными изменениями предупреждает, данные остаются и уходят после входа', async ({page, server, signedIn}) => {
  const user = await signedIn(seedDiary)
  await open(page, '/profile')
  server.mode = 'error'                                                 // синхронизация не проходит, остальной сервер жив
  await page.getByLabel('Цель').fill('Присед 140 кг')
  await page.getByLabel('Имя').focus()
  await expect(page.getByRole('region', {name: 'Аккаунт'}).getByRole('status')).toContainText('не отправлено: 1', {timeout: 15_000})

  await page.getByRole('button', {name: 'Выйти', exact: true}).click()
  const confirm = page.getByRole('dialog', {name: 'Выйти из аккаунта?'})
  await expect(confirm).toContainText('Не отправлено изменений: 1')
  await expect(confirm).toContainText('останутся на этом устройстве')
  // Отмена ничего не делает.
  await confirm.getByRole('button', {name: 'Отмена'}).click()
  await expect(page.getByRole('heading', {name: 'Профиль'})).toBeVisible()
  await page.getByRole('button', {name: 'Выйти', exact: true}).click()
  await page.getByRole('dialog', {name: 'Выйти из аккаунта?'}).getByRole('button', {name: 'Выйти', exact: true}).click()
  await expect(page.getByRole('heading', {name: 'GYM'})).toBeVisible()

  const kept = (await localRecords(page, user.id, 'pref')).find(record => record.id === 'profile')!
  expect((kept.data as {goal: string}).goal).toBe('Присед 140 кг')
  expect(kept.dirty).toBe(true)
  expect(remote(server, user.id, 'pref', 'profile')!.goal).toBe('Жим 100 кг')
  expect(server.sessions.size).toBe(0)                                  // сеанс на сервере завершён

  server.mode = 'ok'
  await page.locator('[data-test=google]').click()
  await synced(page)
  expect(remote(server, user.id, 'pref', 'profile')!.goal).toBe('Присед 140 кг')
})

test('удаление аккаунта требует ввести почту и стирает дневник с сервера и устройства', async ({page, server, signedIn}) => {
  const user = await signedIn(seedDiary)
  await open(page, '/profile')
  await page.getByRole('button', {name: 'Удалить аккаунт'}).click()
  const sheet = page.getByRole('dialog', {name: 'Удалить аккаунт?'})
  const remove = sheet.getByRole('button', {name: 'Удалить навсегда'})
  await expect(remove).toBeDisabled()
  await sheet.getByRole('textbox').fill('alex@example.co')
  await expect(remove).toBeDisabled()
  expect(server.users.has('alex@example.com')).toBe(true)
  await sheet.getByRole('textbox').fill('Alex@Example.com ')
  await expect(remove).toBeEnabled()
  await remove.click()
  await expect(page.getByRole('heading', {name: 'GYM'})).toBeVisible()

  expect(server.users.has('alex@example.com')).toBe(false)
  expect(server.records.has(user.id)).toBe(false)
  expect(server.sessions.size).toBe(0)
  const left = await page.evaluate(async () => ({
    databases: (await indexedDB.databases()).map(db => db.name),
    keys: Object.keys(localStorage),
  }))
  expect(left.databases).not.toContain('gym4:' + user.id)
  expect(left.keys).not.toContain('gym4:user')
  expect(left.keys).not.toContain('gym4:wal:' + user.id)
})

test('удаление аккаунта недоступно без связи с сервером, и дневник при этом цел', async ({page, server, signedIn}) => {
  const user = await signedIn(seedDiary)
  await open(page, '/profile')
  await page.getByRole('button', {name: 'Удалить аккаунт'}).click()
  const sheet = page.getByRole('dialog', {name: 'Удалить аккаунт?'})
  await sheet.getByRole('textbox').fill('alex@example.com')
  server.mode = 'down'
  await sheet.getByRole('button', {name: 'Удалить навсегда'}).click()
  await expect(sheet.getByRole('alert')).toContainText('Аккаунт не удалён')
  expect(server.users.has('alex@example.com')).toBe(true)
  expect((await localRecords(page, user.id, 'workout')).length).toBe(36)
})

test.describe('Отчёт об обновлении при входе', () => {
  test('вернувшийся пользователь видит один раз; номер выпуска уходит на сервер', async ({page, server, signedIn}) => {
    await signedIn((fake, account) => { seedDiary(fake, account); setRelease(290000)(fake, account) })
    const sheet = page.getByRole('dialog', {name: 'Отчёт об обновлении'})
    await expect(sheet).toBeVisible()
    await expect(sheet.locator('.report-list > li')).toHaveCount(15)
    await expect(sheet).toContainText('Уведомление в конце отдыха')     // пункт «Что появилось» раскрыт сразу
    await sheet.getByRole('button', {name: /Известные ограничения/}).click()
    await expect(sheet).toContainText('не медицинское измерение')
    expect(server.user('alex@example.com').release).toBe(290000)         // пока не закрыто — не отмечено
    await sheet.getByRole('button', {name: 'Понятно'}).click()
    await expect(sheet).toHaveCount(0)
    await expect.poll(() => server.user('alex@example.com').release).toBe(300100)
    await page.reload()
    await synced(page)
    await expect(page.getByRole('region', {name: 'Тренировка дня'})).toBeVisible()
    await expect(page.getByRole('dialog')).toHaveCount(0)
  })

  test('на втором устройстве после прочтения не показывается', async ({page, signedIn}) => {
    await signedIn(seedDiary)                                           // на сервере уже текущий номер выпуска
    await expect(page.getByRole('region', {name: 'Тренировка дня'})).toBeVisible()
    await expect(page.getByRole('dialog')).toHaveCount(0)
  })

  test('новый пользователь без дневника его не видит', async ({page, server, signedIn}) => {
    await signedIn(setRelease(0))
    await expect(page.getByRole('button', {name: /Свободная тренировка|Начать без программы/}).first()).toBeVisible()
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await expect.poll(() => server.user('alex@example.com').release).toBe(300100)   // и позже тоже не увидит
    await page.reload()
    await synced(page)
    await expect(page.getByRole('dialog')).toHaveCount(0)
  })
})

test.describe('подсказка установки на iPhone', () => {
  test('видна в Safari на iPhone, скрывается навсегда; в других браузерах её нет', async ({page, signedIn}) => {
    await signedIn(seedDiary)
    const hint = page.getByRole('note').filter({hasText: 'Добавь Gym на экран «Домой»'})
    const iphone = await page.evaluate(() => /iPhone/.test(navigator.userAgent))
    if (!iphone) { await expect(hint).toHaveCount(0); return }
    await expect(hint).toBeVisible()
    await open(page, '/profile')
    await expect(hint).toHaveCount(0)                                    // только на главном экране
    await open(page, '/')
    await hint.getByRole('button', {name: 'Скрыть подсказку'}).click()
    await expect(hint).toHaveCount(0)
    await page.reload()
    await synced(page)
    await expect(page.getByRole('region', {name: 'Тренировка дня'})).toBeVisible()
    await expect(hint).toHaveCount(0)
  })

  test('в установленном приложении подсказки нет', async ({page, signedIn}) => {
    await page.addInitScript(() => { Object.defineProperty(navigator, 'standalone', {value: true, configurable: true}) })
    await signedIn(seedDiary)
    await expect(page.getByRole('region', {name: 'Тренировка дня'})).toBeVisible()
    await expect(page.getByText('Добавь Gym на экран «Домой»')).toHaveCount(0)
  })
})
