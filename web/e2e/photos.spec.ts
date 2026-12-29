// Фото прогресса: уменьшение и загрузка, просмотр, заметка, «до и после», удаление, работа без сервера.
import type {Page} from '@playwright/test'
import {seedPlan} from './data'
import {expect, localRecords, synced, test} from './fixtures'
import {jpegSize, open, png, remote, TODAY} from './helpers-account'

type Photo = {date: string; mediaId: string; note?: string}
const addPhoto = async (page: Page, name: string, buffer: Buffer, mimeType = 'image/png') => {
  await page.locator('input[type=file]').setInputFiles({name, mimeType, buffer})
}
const photosOf = async (page: Page, account: string) => (await localRecords(page, account, 'photo')).map(record => ({id: record.id, ...(record.data as Photo)}))
/** Хранит ли этот браузер файлы в IndexedDB. WebKit в частном (эфемерном) сеансе, как в тестах, — нет. */
const storesBlobs = (page: Page) => page.evaluate(() => new Promise<boolean>(resolve => {
  const request = indexedDB.open('test-blob-probe')
  request.onupgradeneeded = () => { request.result.createObjectStore('probe') }
  request.onerror = () => resolve(false)
  request.onsuccess = () => {
    const db = request.result, tx = db.transaction('probe', 'readwrite')
    tx.objectStore('probe').put(new Blob(['1']), 'x')
    tx.oncomplete = () => { db.close(); resolve(true) }
    tx.onerror = tx.onabort = () => { db.close(); resolve(false) }
  }
}))
const loaded = (page: Page, selector: string) => expect.poll(() => page.locator(selector).first().evaluate(node => (node as HTMLImageElement).naturalWidth || 0)).toBeGreaterThan(0)

test('фото уменьшается, сохраняется на устройстве и загружается на сервер владельца', async ({page, server, signedIn}) => {
  const user = await signedIn(seedPlan)
  await open(page, '/photos')
  await expect(page.getByText('Фото пока нет')).toBeVisible()
  await addPhoto(page, 'front.png', png(2400, 1800))
  const tile = page.getByRole('button', {name: 'Открыть фото: 29 декабря'})
  await expect(tile).toBeVisible()
  await loaded(page, '.photos img')                                     // миниатюра показана с устройства

  const [photo] = await photosOf(page, user.id)
  expect(photo.date).toBe(TODAY)
  expect(photo.mediaId).toMatch(/^[0-9a-f-]{36}$/)
  await synced(page)
  const file = server.media.get(photo.mediaId)!
  expect(file.owner).toBe(user.id)
  expect(file.type).toBe('image/jpeg')
  expect(jpegSize(file.body)).toEqual({width: 1600, height: 1200})       // 2400×1800 уменьшено до 1600 по длинной стороне
  expect(file.body.length).toBeGreaterThan(2000)
  expect(remote(server, user.id, 'photo', photo.id)).toEqual({date: TODAY, mediaId: photo.mediaId})
  expect(server.media.size).toBe(1)

  // Просмотр и заметка.
  await tile.click()
  const viewer = page.getByRole('dialog', {name: '29 декабря'})
  await expect(viewer.getByRole('img', {name: /Фото прогресса, 29 декабря/})).toBeVisible()
  await loaded(page, '.photos-view img')
  await viewer.getByLabel('Заметка').fill('Спереди, утром')
  await viewer.getByLabel('Дата снимка').focus()
  await synced(page)
  expect(remote(server, user.id, 'photo', photo.id)).toEqual({date: TODAY, mediaId: photo.mediaId, note: 'Спереди, утром'})
  await viewer.getByLabel('Дата снимка').fill('2026-12-01')
  await expect(page.getByRole('dialog', {name: '1 декабря'})).toBeVisible()
  await page.getByRole('dialog', {name: '1 декабря'}).getByRole('button', {name: 'Закрыть'}).click()
  await expect(page.getByRole('button', {name: 'Открыть фото: 1 декабря · Спереди, утром'})).toBeVisible()
  await synced(page)
  expect(remote(server, user.id, 'photo', photo.id)!.date).toBe('2026-12-01')
})

test('маленькое фото не увеличивается, а файл не-картинка отклоняется с объяснением', async ({page, server, signedIn}) => {
  const user = await signedIn(seedPlan)
  await open(page, '/photos')
  await addPhoto(page, 'notes.png', Buffer.from('это не картинка'))
  await expect(page.getByText('Не удалось прочитать фото. Подойдут JPEG, PNG и WebP.')).toBeVisible()
  expect(await photosOf(page, user.id)).toHaveLength(0)
  await addPhoto(page, 'small.png', png(320, 480))
  await expect(page.getByRole('button', {name: /Открыть фото/})).toHaveCount(1)
  await synced(page)
  const [photo] = await photosOf(page, user.id)
  expect(jpegSize(server.media.get(photo.mediaId)!.body)).toEqual({width: 320, height: 480})
})

test('«до и после»: два фото, шторка двигается, удаление убирает запись и файл', async ({page, server, signedIn}) => {
  const user = await signedIn(seedPlan)
  await open(page, '/photos')
  await addPhoto(page, 'before.png', png(900, 1200, [40, 90, 200]))
  await expect(page.getByRole('button', {name: /Открыть фото/})).toHaveCount(1)
  await expect(page.getByRole('button', {name: 'До и после'})).toHaveCount(0)   // с одним фото сравнивать нечего
  // Первое фото переносим на месяц назад — оно станет «до».
  await page.getByRole('button', {name: /Открыть фото/}).click()
  await page.getByRole('dialog').getByLabel('Дата снимка').fill('2026-11-29')
  await page.getByRole('dialog', {name: '29 ноября'}).getByRole('button', {name: 'Закрыть'}).click()
  await addPhoto(page, 'after.png', png(900, 1200, [30, 160, 80]))
  await expect(page.getByRole('button', {name: /Открыть фото/})).toHaveCount(2)
  await expect(page.getByRole('region', {name: 'ноябрь 2026'})).toBeVisible()
  await synced(page)
  expect(server.media.size).toBe(2)

  await page.getByRole('button', {name: 'До и после'}).click()
  const compare = page.getByRole('dialog', {name: 'До и после'})
  await expect(compare.getByRole('combobox').first()).toHaveValue((await photosOf(page, user.id)).find(photo => photo.date === '2026-11-29')!.id)
  await expect(compare.getByRole('img', {name: 'До: 29 ноября'})).toBeVisible()
  await expect(compare.getByRole('img', {name: 'После: 29 декабря'})).toBeVisible()
  await expect(compare).toContainText('Между снимками 30 дней')
  const slider = compare.getByRole('slider', {name: 'Граница между фото «до» и «после»'})
  await expect(slider).toHaveValue('50')
  const handle = compare.locator('.handle')
  const start = (await handle.boundingBox())!.x
  await slider.focus()
  for (let i = 0; i < 10; i++) await page.keyboard.press('ArrowRight')
  await expect(slider).toHaveValue('60')
  await expect(slider).toHaveAttribute('aria-valuetext', 'Слева 60% фото «до»')
  expect((await handle.boundingBox())!.x).toBeGreaterThan(start + 10)   // шторка действительно сдвинулась
  // Касанием: палец в левой четверти картинки.
  const box = (await compare.locator('.compare').boundingBox())!
  await slider.fill('25')
  await expect(slider).toHaveValue('25')
  const moved = (await handle.boundingBox())!
  expect(Math.abs(moved.x + moved.width / 2 - (box.x + box.width * 0.25))).toBeLessThan(box.width * 0.05)
  await compare.getByRole('button', {name: 'Закрыть'}).click()

  // Удаление «после».
  const target = (await photosOf(page, user.id)).find(photo => photo.date === TODAY)!
  await page.getByRole('button', {name: 'Открыть фото: 29 декабря'}).click()
  await page.getByRole('dialog', {name: '29 декабря'}).getByRole('button', {name: 'Удалить фото'}).click()
  await page.getByRole('dialog', {name: 'Удалить фото?'}).getByRole('button', {name: 'Удалить фото'}).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.getByRole('button', {name: /Открыть фото/})).toHaveCount(1)
  await synced(page)
  expect(remote(server, user.id, 'photo', target.id)).toBeNull()
  await expect.poll(() => server.media.has(target.mediaId)).toBe(false)
  expect(server.media.size).toBe(1)
  expect((await photosOf(page, user.id)).map(photo => photo.id)).not.toContain(target.id)
  const blobs = await page.evaluate(async account => {
    const db = await new Promise<IDBDatabase>(resolve => { const r = indexedDB.open('gym4:' + account); r.onsuccess = () => resolve(r.result) })
    return new Promise<IDBValidKey[]>(resolve => { const r = db.transaction('blobs').objectStore('blobs').getAllKeys(); r.onsuccess = () => { db.close(); resolve(r.result) } })
  }, user.id)
  expect(blobs).not.toContain(target.mediaId)                           // и файла на устройстве больше нет
})

test('сервер недоступен: фото добавляется на устройстве и загружается, когда связь вернулась', async ({page, server, signedIn}) => {
  const user = await signedIn(seedPlan)
  await open(page, '/photos')
  server.mode = 'down'
  await addPhoto(page, 'offline.png', png(1000, 800))
  if (!await storesBlobs(page)) {
    // Частный режим Safari: файл негде держать до появления связи. Приложение честно отказывает и не создаёт запись без файла.
    await expect(page.getByText(/Этот браузер не хранит фото на устройстве.*Фото не добавлено/)).toBeVisible()
    expect(await photosOf(page, user.id)).toHaveLength(0)
    server.mode = 'ok'
    await addPhoto(page, 'offline.png', png(1000, 800))                 // со связью фото уходит сразу на сервер
    await expect(page.getByRole('button', {name: 'Открыть фото: 29 декабря'})).toBeVisible()
    await loaded(page, '.photos img')
    const [saved] = await photosOf(page, user.id)
    expect(jpegSize(server.media.get(saved.mediaId)!.body)).toEqual({width: 1000, height: 800})
    await synced(page)
    expect(remote(server, user.id, 'photo', saved.id)).toEqual({date: TODAY, mediaId: saved.mediaId})
    return
  }
  await expect(page.getByRole('button', {name: 'Открыть фото: 29 декабря'})).toBeVisible()
  await loaded(page, '.photos img')
  const [photo] = await photosOf(page, user.id)
  await expect(page.locator('html')).not.toHaveAttribute('data-sync', 'synced')
  expect(server.media.size).toBe(0)
  expect(server.list(user.id, 'photo')).toHaveLength(0)
  await page.reload()                                                   // перезагрузка без сервера: фото на месте
  await expect(page.getByRole('button', {name: 'Открыть фото: 29 декабря'})).toBeVisible()
  await loaded(page, '.photos img')

  server.mode = 'ok'
  await page.evaluate(() => window.dispatchEvent(new Event('online')))
  await expect.poll(() => server.media.has(photo.mediaId), {timeout: 20_000}).toBe(true)
  await synced(page)
  expect(server.media.get(photo.mediaId)!.owner).toBe(user.id)
  expect(jpegSize(server.media.get(photo.mediaId)!.body)).toEqual({width: 1000, height: 800})
  expect(remote(server, user.id, 'photo', photo.id)).toEqual({date: TODAY, mediaId: photo.mediaId})
})

test('чужой аккаунт не получает файл фото', async ({page, server, signedIn, browser}) => {
  const user = await signedIn(seedPlan)
  await open(page, '/photos')
  await addPhoto(page, 'private.png', png(600, 600))
  await expect(page.getByRole('button', {name: /Открыть фото/})).toHaveCount(1)
  await synced(page)
  const [photo] = await photosOf(page, user.id)
  const mine = await page.evaluate(async id => (await fetch('/api/media/' + id)).status, photo.mediaId)
  expect(mine).toBe(200)
  const other = await browser.newContext({baseURL: page.url().split('/#')[0]})
  await server.attach(other)
  await server.login(other, 'maria@example.com', new URL(page.url()).origin)
  const stranger = await other.newPage()
  await stranger.goto('/')
  expect(await stranger.evaluate(async id => (await fetch('/api/media/' + id)).status, photo.mediaId)).toBe(404)
  await other.close()
})
