import {test as base, expect, type BrowserContext, type Page} from '@playwright/test'
import {NOW} from './data'
import {FakeServer, type TestUser} from './server'

export const ORIGIN = `http://localhost:${Number(process.env.E2E_PORT) || 4174}`
type Fixtures = {
  server: FakeServer
  /** Открывает приложение вошедшим пользователем. seed выполняется до первой синхронизации. */
  signedIn: (seed?: (server: FakeServer, account: string) => void, email?: string) => Promise<TestUser>
}

/** Фиксированное «сейчас»: расчёты «сегодня», недели и давности воспроизводимы. */
export const freezeClock = (context: BrowserContext) => context.addInitScript(now => {
  const Real = Date, start = Real.now()
  // @ts-expect-error подмена конструктора даты в тестовой странице
  globalThis.Date = class extends Real { constructor(...args: unknown[]) { super(...(args.length ? args as [number] : [now + (Real.now() - start)])) } static now() { return now + (Real.now() - start) } }
}, NOW)

export const test = base.extend<Fixtures>({
  server: async ({context}, use) => {
    const server = new FakeServer()
    await freezeClock(context)
    await server.attach(context)
    await use(server)
  },
  signedIn: async ({server, context, page}, use) => {
    await use(async (seed, email = 'alex@example.com') => {
      const user = await server.login(context, email, ORIGIN)
      seed?.(server, user.id)
      await page.goto('/')
      await expect(page.locator('html[data-sync]')).toBeAttached()
      await synced(page)
      return user
    })
  },
})
export {expect}

/** Ждёт, пока очередь отправки опустеет. */
export const synced = (page: Page) => expect(page.locator('html')).toHaveAttribute('data-sync', 'synced', {timeout: 15_000})
/** Записи локальной базы устройства (мимо интерфейса) — для проверки, что данные действительно сохранены. */
export const localRecords = (page: Page, account: string, kind: string) => page.evaluate(async ({account, kind}) => {
  const db = await new Promise<IDBDatabase>((resolve, reject) => { const r = indexedDB.open('gym4:' + account); r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error) })
  const all = await new Promise<{kind: string; id: string; data: unknown; dirty?: boolean}[]>(resolve => { const r = db.transaction('records').objectStore('records').getAll(); r.onsuccess = () => resolve(r.result) })
  db.close()
  return all.filter(record => record.kind === kind && record.data !== null)
}, {account, kind})
