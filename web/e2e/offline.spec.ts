// Сеть пропадает и возвращается; два устройства; смена аккаунта; истечение сессии.
import {seedDiary} from './data'
import {expect, localRecords, ORIGIN, synced, test} from './fixtures'
import {FakeServer} from './server'

const startAndLog = async (page: import('@playwright/test').Page, sets: number) => {
  await page.getByRole('region', {name: 'Тренировка дня'}).getByRole('button', {name: 'Начать тренировку'}).click()
  for (let i = 0; i < sets; i++) await page.getByRole('button', {name: 'Записать подход'}).click()
}
const draftOn = (server: FakeServer, account: string) => server.list(account, 'workout').find(row => !(row.data as {finished?: boolean}).finished)
const doneSets = (data: unknown) => (data as {items: {sets: {done?: boolean}[]}[]}).items.flatMap(item => item.sets).filter(set => set.done).length

test('без сети подходы пишутся, после возвращения сети уходят на сервер @smoke', async ({page, server, signedIn}) => {
  const user = await signedIn(seedDiary)
  server.mode = 'down'
  await startAndLog(page, 3)
  await expect(page.getByText('3 из 14 подходов')).toBeVisible()
  expect(draftOn(server, user.id)).toBeUndefined()                   // сервер ничего не получил
  expect(doneSets((await localRecords(page, user.id, 'workout')).find(r => !(r.data as {finished?: boolean}).finished)!.data)).toBe(3)
  await page.reload()                                                // перезагрузка без сети: данные на месте
  await expect(page.getByText('3 из 14 подходов')).toBeVisible()
  server.mode = 'ok'
  // Событие «сеть вернулась» повторяется: сразу после перезагрузки оболочка могла ещё не подписаться на него
  // (подписка ставится после первой отрисовки), и единственное событие терялось бы.
  await expect(async () => {
    await page.evaluate(() => window.dispatchEvent(new Event('online')))
    await expect.poll(() => { const draft = draftOn(server, user.id); return draft ? doneSets(draft.data) : 0 }, {timeout: 3_000}).toBe(3)
  }).toPass({timeout: 20_000})
})

test('ошибка сервера не теряет данные и не дублирует их при повторе', async ({page, server, signedIn}) => {
  const user = await signedIn(seedDiary)
  const before = server.list(user.id, 'workout').length
  server.mode = 'error'
  await startAndLog(page, 2)
  await expect(page.locator('html')).not.toHaveAttribute('data-sync', 'synced')
  server.mode = 'ok'
  await page.evaluate(() => window.dispatchEvent(new Event('online')))
  await expect.poll(() => server.list(user.id, 'workout').length, {timeout: 20_000}).toBe(before + 1)
  await synced(page)
  expect(server.list(user.id, 'workout').length).toBe(before + 1)    // ровно одна новая тренировка
})

test('правка с другого устройства приходит без перезагрузки', async ({page, server, signedIn}) => {
  const user = await signedIn(seedDiary)
  server.put(user.id, 'pref', 'profile', {name: 'Саша'})
  await page.evaluate(() => { document.dispatchEvent(new Event('visibilitychange')); window.dispatchEvent(new Event('focus')); window.dispatchEvent(new Event('online')) })
  await expect(page.getByRole('heading', {level: 1})).toContainText('Саша', {timeout: 20_000})
})

test('конфликт двух устройств: своя версия остаётся, чужая сохраняется в копиях', async ({page, server, signedIn}) => {
  const user = await signedIn(seedDiary)
  server.mode = 'down'
  await startAndLog(page, 1)
  const local = (await localRecords(page, user.id, 'workout')).find(r => !(r.data as {finished?: boolean}).finished)!
  // Пока устройство было без сети, «другое устройство» создало запись с тем же идентификатором.
  server.put(user.id, 'workout', local.id, {date: '2026-12-29', name: 'С другого устройства', items: []})
  server.mode = 'ok'
  await page.evaluate(() => window.dispatchEvent(new Event('online')))
  await expect.poll(() => (server.get(user.id, 'workout', local.id)?.data as {name?: string})?.name, {timeout: 20_000}).not.toBe('С другого устройства')
  await expect(page.getByText('1 из 14 подходов')).toBeVisible()      // свой подход на месте
  const copies = await page.evaluate(async account => {
    const db = await new Promise<IDBDatabase>(resolve => { const r = indexedDB.open('gym4:' + account); r.onsuccess = () => resolve(r.result) })
    return new Promise<unknown[]>(resolve => { const r = db.transaction('copies').objectStore('copies').getAll(); r.onsuccess = () => { db.close(); resolve(r.result) } })
  }, user.id)
  expect(JSON.stringify(copies)).toContain('С другого устройства')
})

test('смена аккаунта: чужой дневник не виден и не уходит на сервер под другим именем', async ({page, server, context, signedIn}) => {
  const first = await signedIn(seedDiary)
  await expect(page.getByText('Свежие рекорды')).toBeVisible()
  // Первый пользователь оставил неотправленные данные и вышел.
  server.mode = 'down'
  await startAndLog(page, 1)
  server.mode = 'ok'
  await context.clearCookies()
  await page.evaluate(() => localStorage.removeItem('gym4:user'))
  const second = await server.login(context, 'maria@example.com', ORIGIN)
  await page.goto('/')
  await synced(page)
  await expect(page.getByText('Свежие рекорды')).toHaveCount(0)
  expect(server.list(second.id, 'workout')).toHaveLength(0)
  expect(await localRecords(page, second.id, 'workout')).toHaveLength(0)
  expect((await localRecords(page, first.id, 'workout')).length).toBeGreaterThan(0)   // дневник первого лежит отдельно
})

test('сессия истекла: дневник остаётся, приложение просит войти и досылает данные после входа', async ({page, server, signedIn}) => {
  const user = await signedIn(seedDiary)
  server.expire(user.id)
  await startAndLog(page, 1)
  await expect(page.locator('html[data-sync=expired]')).toBeAttached({timeout: 20_000})
  await expect(page.getByText('1 из 14 подходов')).toBeVisible()
  expect(draftOn(server, user.id)).toBeUndefined()
  await page.getByRole('button', {name: 'Свернуть тренировку'}).click()
  await page.getByRole('button', {name: /Войти/}).first().click()
  await page.locator('[data-test=google]').click()
  await expect.poll(() => draftOn(server, user.id) !== undefined, {timeout: 20_000}).toBe(true)
})
