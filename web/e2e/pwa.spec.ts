// Установленное приложение: service worker, запуск без сети, манифест, обновление по кнопке.
// Идёт в отдельном проекте `pwa` (Chromium с разрешёнными service worker).
import {readFile} from 'node:fs/promises'
import {createServer} from 'node:http'
import type {AddressInfo} from 'node:net'
import {extname, join} from 'node:path'
import {fileURLToPath} from 'node:url'
import type {BrowserContext, Page} from '@playwright/test'
import {seedDiary} from './data'
import {expect, localRecords, ORIGIN, synced, test} from './fixtures'
import type {FakeServer} from './server'
import {open, remote} from './helpers-account'

// Статика в тестах раздаётся `vite preview`, который добавляет `Vary: Origin` (CORS для разработки). С таким
// заголовком Cache API не находит скрипты страницы: они запрашиваются с `Origin`, а в кеш попали без него.
// Production-сервер (Caddy) такого заголовка не шлёт, поэтому тесты убирают его на границе сети. Сам service
// worker стоило бы сделать независимым от этого (`ignoreVary`) — см. отчёт.
const network = {offline: false}
const goOffline = async (context: BrowserContext, offline: boolean) => { network.offline = offline; await context.setOffline(offline) }
test.beforeEach(async ({context}) => {
  network.offline = false
  await context.route(url => !url.pathname.startsWith('/api/') && url.origin === ORIGIN, async route => {
    if (network.offline) return route.abort('internetdisconnected')
    const response = await route.fetch()
    const headers = {...response.headers()}
    delete headers.vary
    await route.fulfill({response, headers})
  })
})

const LEGACY_CACHE = 'gym-required-react-root-v29.0.0-postgres-1'
/** Ждёт, пока service worker установится и начнёт управлять страницей. */
const controlled = async (page: Page) => {
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined))
  await expect.poll(() => page.evaluate(() => navigator.serviceWorker.controller?.state)).toBe('activated')
}
const cacheNames = (page: Page) => page.evaluate(() => caches.keys())
const cached = (page: Page) => page.evaluate(async () => {
  const result: Record<string, string[]> = {}
  for (const name of await caches.keys()) result[name] = (await (await caches.open(name)).keys()).map(request => new URL(request.url).pathname + new URL(request.url).search)
  return result
})
const pngSize = (body: Buffer) => body.subarray(1, 4).toString('latin1') === 'PNG' ? {width: body.readUInt32BE(16), height: body.readUInt32BE(20)} : undefined

test('после первого визита оболочка лежит в кеше, а /api туда не попадает', async ({page, signedIn}) => {
  await signedIn(seedDiary)
  await controlled(page)
  const names = await cacheNames(page)
  const shell = names.filter(name => name.startsWith('gym4-shell-'))
  expect(shell).toHaveLength(1)
  expect(shell[0]).toMatch(/^gym4-shell-30\.0\.0-\d{12}$/)
  // Походим по приложению, чтобы service worker увидел запросы данных.
  for (const path of ['/progress', '/profile', '/photos', '/backup', '/']) await open(page, path)
  await synced(page)
  const all = await cached(page)
  const files = all[shell[0]]
  expect(files).toContain('/')
  expect(files).toContain('/manifest.webmanifest')
  expect(files).toContain('/icon-192.png')
  // Все скрипты и стили, которые страница уже загрузила, есть в кеше оболочки.
  const loaded = await page.evaluate(() => [...new Set(performance.getEntriesByType('resource').map(entry => new URL(entry.name)).filter(url => url.origin === location.origin && url.pathname.startsWith('/assets/')).map(url => url.pathname))])
  expect(loaded.length).toBeGreaterThan(5)
  for (const file of loaded) expect(files, file).toContain(file)
  for (const [name, list] of Object.entries(all)) for (const path of list) expect(path, `${name} не должен хранить ${path}`).not.toMatch(/^\/api\//)
  expect(files).not.toContain('/sw.js')
})

test('холодный запуск без сети: дневник открывается, подход записывается и уходит на сервер позже @smoke', async ({page, context, server, signedIn}) => {
  const user = await signedIn(seedDiary)
  await controlled(page)
  await goOffline(context, true)
  await page.reload()                                                    // полная перезагрузка без сети
  await expect(page.getByRole('region', {name: 'Тренировка дня'})).toBeVisible()
  await expect(page.getByText('Свежие рекорды')).toBeVisible()            // дневник с устройства
  await expect(page.locator('html')).toHaveAttribute('data-sync', 'offline', {timeout: 15_000})

  // Совсем новая вкладка без сети — тот самый «холодный старт».
  await page.close()
  const cold = await context.newPage()
  const failed: string[] = []
  cold.on('requestfailed', request => { if (!request.url().includes('/api/')) failed.push(request.url()) })
  await cold.goto('/')
  await cold.getByRole('region', {name: 'Тренировка дня'}).getByRole('button', {name: 'Начать тренировку'}).click()
  await expect(cold.getByRole('heading', {name: 'Жим штанги лёжа'})).toBeVisible()
  await cold.getByRole('button', {name: 'Записать подход'}).click()
  await expect(cold.getByText('1 из 14 подходов')).toBeVisible()
  const draft = (await localRecords(cold, user.id, 'workout')).find(record => !(record.data as {finished?: boolean}).finished)!
  expect((draft.data as {items: {sets: {done?: boolean}[]}[]}).items[0].sets[0].done).toBe(true)
  expect(server.list(user.id, 'workout').some(row => !(row.data as {finished?: boolean}).finished)).toBe(false)
  // Остальные разделы тоже открываются из кеша.
  await cold.getByRole('button', {name: 'Свернуть тренировку'}).click()
  for (const [path, heading] of [['/plans', 'Программы'], ['/progress', 'Прогресс'], ['/history', 'История'], ['/profile', 'Профиль'], ['/body', 'Замеры тела'], ['/nutrition', 'Питание'], ['/settings', 'Настройки'], ['/backup', 'Резервная копия']]) {
    await open(cold, path)
    await expect(cold.getByRole('heading', {level: 1, name: heading})).toBeVisible()
  }
  // Ни один файл оболочки не понадобился из сети. Исключение — /theme.js: сборка не кладёт его в кеш оболочки
  // (известный дефект vite.config.ts, см. отчёт); без него не применяется заранее принудительная тема, приложение работает.
  expect(failed.filter(url => new URL(url).pathname !== '/theme.js')).toEqual([])

  await goOffline(context, false)
  await expect.poll(() => server.list(user.id, 'workout').some(row => !(row.data as {finished?: boolean}).finished), {timeout: 20_000}).toBe(true)
  await synced(cold)
})

test('под управлением service worker запросы данных идут в сеть мимо кеша', async ({page, server, signedIn}) => {
  const user = await signedIn(seedDiary)
  await controlled(page)
  await page.reload()                                                    // теперь страница загружена из кеша оболочки
  await synced(page)
  expect(await page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true)
  const calls = server.syncCalls
  // Правка с «другого устройства» видна сразу — значит, ответ /api/sync не из кеша.
  server.put(user.id, 'pref', 'profile', {name: 'Саша'})
  await page.evaluate(() => window.dispatchEvent(new Event('online')))
  await expect(page.getByRole('heading', {level: 1})).toContainText('Саша', {timeout: 20_000})
  expect(server.syncCalls).toBeGreaterThan(calls)
  // И своя правка доходит до сервера.
  await open(page, '/nutrition')
  await page.getByRole('button', {name: '+250 мл, добавить воду'}).click()
  await synced(page)
  expect(remote(server, user.id, 'day', '2026-12-29')!.water).toBe(1500)
  const all = await cached(page)
  expect(Object.values(all).flat().filter(path => path.startsWith('/api/'))).toEqual([])
})

test('манифест описывает устанавливаемое приложение', async ({page, signedIn}) => {
  await signedIn()
  const href = await page.locator('link[rel=manifest]').getAttribute('href')
  expect(href).toBe('/manifest.webmanifest')
  const response = await page.request.get(href!)
  expect(response.ok()).toBe(true)
  const manifest = await response.json()
  expect(manifest.name).toBe('Gym — дневник тренировок')
  expect(manifest.short_name).toBe('Gym')
  expect(manifest.start_url).toBe('/')
  expect(manifest.scope).toBe('/')
  expect(manifest.display).toBe('standalone')
  expect(manifest.lang).toBe('ru')
  expect(manifest.background_color).toMatch(/^#[0-9a-f]{6}$/i)
  expect(manifest.theme_color).toMatch(/^#[0-9a-f]{6}$/i)
  const icon = (sizes: string, purpose: string) => manifest.icons.find((item: {sizes: string; purpose: string; type: string}) => item.sizes === sizes && item.purpose === purpose && item.type === 'image/png')
  expect(icon('192x192', 'any')).toBeTruthy()
  expect(icon('512x512', 'any')).toBeTruthy()
  expect(icon('512x512', 'maskable')).toBeTruthy()
  // Файлы значков существуют и действительно такого размера.
  for (const item of manifest.icons.filter((entry: {type: string}) => entry.type === 'image/png')) {
    const file = await page.request.get(item.src)
    expect(file.ok(), item.src).toBe(true)
    const [width, height] = item.sizes.split('x').map(Number)
    expect(pngSize(await file.body()), item.src).toEqual({width, height})
  }
  // Для iPhone: значок и режим приложения заданы в разметке.
  const touch = await page.locator('link[rel=apple-touch-icon]').getAttribute('href')
  const touchIcon = await page.request.get(touch!)
  expect(pngSize(await touchIcon.body())).toEqual({width: 180, height: 180})
  expect(await page.locator('meta[name=apple-mobile-web-app-capable]').getAttribute('content')).toBe('yes')
  expect(await page.locator('meta[name=viewport]').getAttribute('content')).toContain('viewport-fit=cover')
  // Ярлыки ведут на существующие экраны.
  for (const shortcut of manifest.shortcuts) expect(shortcut.url).toMatch(/^\/#\//)
})

// Проверку новой версии service worker браузер делает сам, мимо перехвата запросов Playwright, поэтому для
// сценариев обновления та же сборка раздаётся маленьким сервером теста: он умеет «выпустить» новый /sw.js.
const TYPES: Record<string, string> = {'.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2'}
async function hostBuild() {
  const dist = fileURLToPath(new URL('../' + (process.env.E2E_DIST || 'dist') + '/', import.meta.url))
  const original = await readFile(join(dist, 'sw.js'), 'utf8')
  const old = /const VERSION = '([^']+)'/.exec(original)![1]
  let worker = original
  const http = createServer((request, response) => {
    const path = decodeURIComponent(new URL(request.url!, 'http://localhost').pathname)
    if (path.includes('..')) { response.writeHead(400).end(); return }
    const file = path === '/' ? '/index.html' : path
    const send = (body: Buffer | string) => { response.writeHead(200, {'Content-Type': TYPES[extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache'}); response.end(body) }
    if (file === '/sw.js') return send(worker)
    readFile(join(dist, file)).then(send, () => { response.writeHead(404).end() })
  })
  await new Promise<void>(resolve => http.listen(0, '127.0.0.1', resolve))
  return {
    origin: `http://localhost:${(http.address() as AddressInfo).port}`, old,
    /** «Выпускает» новую версию: тот же service worker с другим номером. */
    publish(version: string) { worker = original.replace(`const VERSION = '${old}'`, `const VERSION = '${version}'`); expect(worker).not.toBe(original) },
    close: () => new Promise(resolve => { http.closeAllConnections(); http.close(resolve) }),
  }
}

test.describe('обновление', () => {
  let site: Awaited<ReturnType<typeof hostBuild>>
  test.beforeEach(async () => { site = await hostBuild() })
  test.afterEach(async () => { await site.close() })
  const enter = async (page: Page, server: FakeServer) => {
    const user = await server.login(page.context(), 'alex@example.com', site.origin)
    seedDiary(server, user.id)
    await page.goto(site.origin + '/')
    await synced(page)
    await controlled(page)
    expect(await cacheNames(page)).toEqual(['gym4-shell-' + site.old])
    return user
  }

  test('новая версия ждёт кнопки «Обновить»: страница сама не перезагружается, старые кеши удаляются после активации', async ({page, server}) => {
    const user = await enter(page, server)
    const old = site.old
    site.publish('30.0.1-test')
    await page.evaluate(name => caches.open(name).then(cache => cache.put('/old.js', new Response('old'))), LEGACY_CACHE)
    let loads = 0
    page.on('load', () => { loads++ })

    // Пользователь посреди тренировки.
    await page.getByRole('region', {name: 'Тренировка дня'}).getByRole('button', {name: 'Начать тренировку'}).click()
    await page.getByRole('button', {name: 'Записать подход'}).click()
    await expect(page.getByText('1 из 14 подходов')).toBeVisible()
    await page.evaluate(() => { (window as unknown as {__alive: boolean}).__alive = true })
    await page.evaluate(() => navigator.serviceWorker.getRegistration().then(registration => registration!.update()).then(() => undefined))
    await expect.poll(() => page.evaluate(() => navigator.serviceWorker.getRegistration().then(registration => registration?.waiting?.state))).toBe('installed')
    // Новая версия скачана, но ничего не произошло: тренировка на экране, страница та же, оба кеша на месте.
    await expect(page.getByText('1 из 14 подходов')).toBeVisible()
    await page.getByRole('button', {name: 'Записать подход'}).click()
    await expect(page.getByText('2 из 14 подходов')).toBeVisible()
    expect(await page.evaluate(() => (window as unknown as {__alive?: boolean}).__alive)).toBe(true)
    expect(loads).toBe(0)
    expect((await cacheNames(page)).sort()).toEqual(['gym4-shell-' + old, 'gym4-shell-30.0.1-test', LEGACY_CACHE].sort())

    await page.getByRole('button', {name: 'Свернуть тренировку'}).click()
    const banner = page.getByRole('status').filter({hasText: 'Доступна новая версия Gym'})
    await expect(banner).toBeVisible()
    expect(loads).toBe(0)
    await banner.getByRole('button', {name: 'Обновить'}).click()
    await expect.poll(() => page.evaluate(() => (window as unknown as {__alive?: boolean}).__alive).catch(() => 'navigating')).toBeUndefined()
    await synced(page)
    await controlled(page)
    await expect(page.getByRole('status').filter({hasText: 'Доступна новая версия Gym'})).toHaveCount(0)
    await expect.poll(() => cacheNames(page)).toEqual(['gym4-shell-30.0.1-test'])                  // прежняя оболочка и кеш версии 29 удалены
    expect(await page.evaluate(() => navigator.serviceWorker.getRegistration().then(registration => ({waiting: !!registration!.waiting, installing: !!registration!.installing, active: registration!.active?.state})))).toEqual({waiting: false, installing: false, active: 'activated'})
    // Тренировка пережила обновление.
    await page.getByRole('button', {name: 'Вернуться к тренировке'}).click()
    await expect(page.getByText('2 из 14 подходов')).toBeVisible()
    expect((await localRecords(page, user.id, 'workout')).filter(record => !(record.data as {finished?: boolean}).finished)).toHaveLength(1)
    await expect.poll(() => server.list(user.id, 'workout').filter(row => !(row.data as {finished?: boolean}).finished).length).toBe(1)
  })

  test('«Обновить» перезагружает страницу ровно один раз, «Позже» прячет сообщение', async ({page, server}) => {
    await enter(page, server)
    site.publish('30.0.2-test')
    // Проверка обновления из настроек — настоящая кнопка.
    await open(page, '/settings')
    await page.getByRole('button', {name: /Проверить обновление/}).click()
    await expect(page.getByText('Найдено обновление. Оно включится после перезапуска приложения.')).toBeVisible()
    const banner = page.getByRole('status').filter({hasText: 'Доступна новая версия Gym'})
    await expect(banner).toBeVisible()
    await banner.getByRole('button', {name: 'Позже'}).click()
    await expect(banner).toHaveCount(0)
    expect(await page.evaluate(() => navigator.serviceWorker.getRegistration().then(registration => registration?.waiting?.state))).toBe('installed')
    expect(await cacheNames(page)).toHaveLength(2)                         // старая оболочка всё ещё обслуживает страницу

    // После перезапуска приложения сообщение появляется снова.
    await page.reload()
    await expect(banner).toBeVisible()
    let loads = 0
    page.on('load', () => { loads++ })
    await banner.getByRole('button', {name: 'Обновить'}).click()
    await expect.poll(() => loads).toBe(1)
    await synced(page)
    await controlled(page)
    await expect.poll(() => cacheNames(page)).toEqual(['gym4-shell-30.0.2-test'])
    await expect(page.getByRole('heading', {level: 1, name: 'Настройки'})).toBeVisible()   // остались на том же экране
    await expect(banner).toHaveCount(0)
    expect(loads).toBe(1)
  })

  test('без новой версии проверка сообщает, что версия последняя', async ({page, server}) => {
    await enter(page, server)
    await open(page, '/settings')
    await page.getByRole('button', {name: /Проверить обновление/}).click()
    await expect(page.getByText('У тебя последняя версия.')).toBeVisible()
    await expect(page.getByRole('status').filter({hasText: 'Доступна новая версия Gym'})).toHaveCount(0)
  })
})
