// Дымовая проверка на настоящем стеке: Caddy с production-заголовками → Fastify → PostgreSQL (стенд на сервере).
// Запуск: STAGE_URL=http://localhost:18445 npx playwright test --project=stage
// Вход — тестовой проверкой стенда (GYM_TEST_VERIFIER); в production её нет, там вход проверяется с владельцем.
import {expect, test, type Page} from '@playwright/test'

const sub = 'stage-' + Date.now()
const email = sub + '@example.com'

/** Запрос к API из страницы — с её cookie и происхождением, как делает приложение. */
const api = (page: Page, route: string, body: unknown = {}) => page.evaluate(async ([route, body]) => {
  const response = await fetch('/api/' + route, {method: 'POST', credentials: 'same-origin', cache: 'no-store',
    headers: {'Content-Type': 'application/json', 'X-Gym': '1'}, body: JSON.stringify(body)})
  return {status: response.status, json: await response.json().catch(() => null)}
}, [route, body] as const)

async function signIn(page: Page) {
  await page.goto('/')
  const config = await api(page, 'config')
  expect(config.status).toBe(200)
  const login = await api(page, 'google', {credential: JSON.stringify({sub, email, name: 'Стенд', nonce: config.json.nonce})})
  expect(login.status, JSON.stringify(login.json)).toBe(200)
  await page.reload()
  await expect(page.locator('html[data-sync=synced]')).toBeAttached({timeout: 20_000})
  return login.json.user as {id: string; email: string}
}
type Row = {kind: string; id: string; data: {finished?: boolean; items?: {sets: {done?: boolean}[]}[]} | null}
const pull = async (page: Page, account: string) => ((await api(page, 'sync', {account, since: 0, push: []})).json.changes as Row[])
const doneSets = (rows: Row[]) => rows.filter(row => row.kind === 'workout' && row.data)
  .reduce((sum, row) => sum + (row.data!.items || []).reduce((n, item) => n + item.sets.filter(set => set.done).length, 0), 0)

test('настоящий стек: заголовки, вход, программа, подход, второе устройство, офлайн, файл, удаление', async ({page, browser, context}) => {
  test.setTimeout(180_000)
  const problems: string[] = []
  page.on('console', message => { if (message.type() === 'error') problems.push(message.text()) })
  page.on('pageerror', error => problems.push(String(error)))

  // Заголовки безопасности и кеширование — те же, что будут в production (кроме HSTS: стенд без TLS).
  const index = await page.request.get('/')
  const headers = index.headers()
  expect(headers['content-security-policy']).toContain("script-src 'self'")
  expect(headers['content-security-policy']).not.toContain("'unsafe-inline' 'unsafe-eval'")
  expect(headers['x-content-type-options']).toBe('nosniff')
  expect(headers['cache-control']).toMatch(/no-cache|no-store|max-age=0/)
  const asset = /assets\/index-[\w-]+\.js/.exec(await index.text())![0]
  expect((await page.request.get('/' + asset)).headers()['cache-control']).toContain('immutable')
  expect((await page.request.get('/sw.js')).headers()['cache-control']).toMatch(/no-cache|no-store|max-age=0/)
  expect((await page.request.get('/api/health')).headers()['cache-control']).toContain('no-store')
  // Чужое происхождение и запрос без служебного заголовка отклоняются.
  expect((await page.request.post('/api/me', {headers: {origin: 'https://evil.example', 'x-gym': '1'}})).status()).toBe(403)
  expect((await page.request.post('/api/me', {headers: {origin: new URL(index.url()).origin}})).status()).toBe(403)

  const user = await signIn(page)

  // Новичок выбирает готовую программу и записывает первый подход.
  await page.getByRole('button', {name: 'Выбрать программу'}).click()
  const ready = page.getByRole('region', {name: 'Готовые программы'})
  await ready.locator('ul.list > li button').first().click()
  await page.getByRole('dialog').getByRole('button', {name: 'Добавить и выбрать'}).click()
  await page.getByRole('navigation', {name: 'Основная навигация'}).getByRole('button', {name: 'Сегодня'}).click()
  await page.getByRole('region', {name: 'Тренировка дня'}).getByRole('button', {name: 'Начать тренировку'}).click()
  await page.getByRole('button', {name: 'Записать подход'}).click()
  await expect(page.locator('html[data-sync=synced]')).toBeAttached({timeout: 20_000})
  expect(doneSets(await pull(page, user.id))).toBe(1)

  // Второе устройство того же аккаунта видит программу и незавершённую тренировку.
  const other = await browser.newContext({...test.info().project.use, serviceWorkers: 'allow'})
  const second = await other.newPage()
  const same = await signIn(second)
  expect(same.id).toBe(user.id)
  const seen = await pull(second, user.id)
  expect(seen.filter(row => row.kind === 'plan' && row.data)).toHaveLength(1)
  expect(doneSets(seen)).toBe(1)
  // Чужой аккаунт в запросе синхронизации отклоняется.
  expect((await api(second, 'sync', {account: '00000000-0000-4000-8000-000000000000', since: 0, push: []})).status).toBeGreaterThanOrEqual(400)

  // Service worker установлен; без сети приложение открывается и пишет подход, с сетью — досылает.
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined))
  await page.reload()
  await page.evaluate(() => new Promise<void>(done => { if (navigator.serviceWorker.controller) done(); else navigator.serviceWorker.addEventListener('controllerchange', () => done()) }))
  await context.setOffline(true)
  await page.reload()
  await expect(page.getByRole('button', {name: 'Записать подход'})).toBeVisible({timeout: 15_000})
  await page.getByRole('button', {name: /Пропустить|Дальше|Закончить отдых/}).first().click({timeout: 3_000}).catch(() => {})
  await page.getByRole('button', {name: 'Записать подход'}).click()
  await page.reload()                                                 // перезагрузка без сети: подход на месте
  await expect(page.getByText(/^2 из \d+ подход/)).toBeVisible({timeout: 15_000})
  await context.setOffline(false)
  await expect(page.locator('html[data-sync=synced]')).toBeAttached({timeout: 30_000})
  expect(doneSets(await pull(second, user.id))).toBe(2)

  // Файл фото: загрузка, чтение владельцем, отказ без сессии.
  const media = await page.evaluate(async () => {
    const canvas = document.createElement('canvas'); canvas.width = canvas.height = 32
    canvas.getContext('2d')!.fillRect(0, 0, 32, 32)
    const blob = await new Promise<Blob>(done => canvas.toBlob(b => done(b!), 'image/jpeg', 0.8))
    const id = crypto.randomUUID()
    const put = await fetch('/api/media/' + id, {method: 'PUT', credentials: 'same-origin', headers: {'Content-Type': 'image/jpeg', 'X-Gym': '1'}, body: await blob.arrayBuffer()})
    const get = await fetch('/api/media/' + id, {credentials: 'same-origin'})
    return {id, put: put.status, get: get.status, sent: blob.size, received: (await get.arrayBuffer()).byteLength, type: get.headers.get('content-type')}
  })
  expect(media.put).toBeLessThan(300)
  expect(media).toMatchObject({get: 200, received: media.sent, type: 'image/jpeg'})
  const anonymous = await browser.newContext()
  expect((await anonymous.request.get(new URL('/api/media/' + media.id, index.url()).href)).status()).toBe(401)
  await anonymous.close()

  // Удаление аккаунта убирает данные и завершает сессии на обоих устройствах.
  expect((await api(page, 'account/delete', {account: user.id, confirm: 'не та почта'})).status).toBe(400)
  expect((await api(page, 'account/delete', {account: user.id, confirm: user.email})).status).toBe(200)
  expect((await api(second, 'me')).json.user).toBeNull()
  await other.close()

  expect(problems.filter(text => !/Failed to load resource|net::ERR_INTERNET_DISCONNECTED|ERR_FAILED/.test(text)), 'ошибки консоли, включая нарушения CSP').toEqual([])
})
