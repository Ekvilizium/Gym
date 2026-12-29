// Общие помощники для тестов профиля, данных и доступности.
import {deflateSync} from 'node:zlib'
import {readFileSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import type {BrowserContext, Download, Locator, Page} from '@playwright/test'
import {expect, ORIGIN, synced} from './fixtures'
import type {FakeServer} from './server'

export const TODAY = '2026-12-29'
export type Stored = {kind: string; id: string; data: unknown; dirty?: boolean}

/** Переход по адресу внутри приложения (маршрут хранится в hash). */
export async function open(page: Page, path: string) {
  await page.evaluate(target => { location.hash = target }, path)
}

/** Поле с числом: открывает свою клавиатуру и набирает значение («82,5»). */
export async function enterNumber(page: Page, scope: Page | Locator, label: string, value: string) {
  await scope.getByRole('button', {name: new RegExp('^' + label)}).click()
  const pad = page.getByRole('dialog', {name: label, exact: true})
  await expect(pad).toBeVisible()
  for (const key of value) await pad.getByRole('button', {name: key === ',' ? 'Запятая' : key, exact: true}).click()
  await pad.getByRole('button', {name: 'Готово'}).click()
  await expect(pad).toHaveCount(0)
}

/** Все живые записи локальной базы устройства. */
export const localAll = (page: Page, account: string) => page.evaluate(async account => {
  const db = await new Promise<IDBDatabase>((resolve, reject) => { const r = indexedDB.open('gym4:' + account); r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error) })
  const all = await new Promise<{kind: string; id: string; data: unknown; dirty?: boolean}[]>(resolve => { const r = db.transaction('records').objectStore('records').getAll(); r.onsuccess = () => resolve(r.result) })
  db.close()
  return all.filter(record => record.data !== null).map(({kind, id, data, dirty}) => ({kind, id, data, dirty}))
}, account) as Promise<Stored[]>

export const localOne = async (page: Page, account: string, kind: string, id: string) =>
  (await localAll(page, account)).find(record => record.kind === kind && record.id === id)?.data as Record<string, any> | undefined

/** Данные записи на тестовом сервере. */
export const remote = (server: FakeServer, account: string, kind: string, id: string) => server.get(account, kind, id)?.data as Record<string, any> | null | undefined

/** JSON с отсортированными ключами — сравнение записей независимо от порядка полей. */
export function canonical(value: unknown): string {
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']'
  if (value && typeof value === 'object') return '{' + Object.keys(value).filter(key => (value as Record<string, unknown>)[key] !== undefined).sort()
    .map(key => JSON.stringify(key) + ':' + canonical((value as Record<string, unknown>)[key])).join(',') + '}'
  return JSON.stringify(value) ?? 'null'
}
export const sorted = (records: {kind: string; id: string; data: unknown}[]) =>
  records.map(({kind, id, data}) => `${kind}/${id} ${canonical(data)}`).sort()
export const countKinds = (records: {kind: string}[]) => {
  const counts: Record<string, number> = {}
  for (const record of records) counts[record.kind] = (counts[record.kind] || 0) + 1
  return counts
}

export const downloadText = async (download: Download) => readFileSync(await download.path(), 'utf8')
export const fixture = (name: string) => fileURLToPath(new URL('./files/' + name, import.meta.url))

/** Выход и вход другим пользователем в том же браузере (как в offline.spec). */
export async function switchAccount(page: Page, context: BrowserContext, server: FakeServer, email: string) {
  await context.clearCookies()
  await page.evaluate(() => localStorage.removeItem('gym4:user'))
  const user = await server.login(context, email, ORIGIN)
  await page.goto('/')
  await expect(page.locator('html[data-sync]')).toBeAttached()
  await synced(page)
  return user
}

// ── Настоящий PNG без зависимостей ─────────────────────────────────────────────────────
const crcTable = Array.from({length: 256}, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0 })
const crc = (buffer: Buffer) => { let c = 0xffffffff; for (const byte of buffer) c = crcTable[(c ^ byte) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0 }
const chunk = (type: string, data: Buffer) => {
  const head = Buffer.alloc(4); head.writeUInt32BE(data.length)
  const body = Buffer.concat([Buffer.from(type, 'latin1'), data]), tail = Buffer.alloc(4); tail.writeUInt32BE(crc(body))
  return Buffer.concat([head, body, tail])
}
/** PNG заданного размера: вертикальные полосы двух цветов, чтобы картинка не была однотонной. */
export function png(width: number, height: number, [r, g, b]: [number, number, number] = [200, 60, 40]) {
  const row = Buffer.alloc(1 + width * 3)
  for (let x = 0; x < width; x++) { const dark = Math.floor(x / 40) % 2 ? 0.55 : 1; row[1 + x * 3] = r * dark; row[2 + x * 3] = g * dark; row[3 + x * 3] = b * dark }
  const raw = Buffer.concat(Array.from({length: height}, () => row))
  const header = Buffer.alloc(13); header.writeUInt32BE(width, 0); header.writeUInt32BE(height, 4); header[8] = 8; header[9] = 2
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', header), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))])
}
/** Размер JPEG из заголовка кадра (SOF0–SOF2). */
export function jpegSize(body: Buffer) {
  if (body[0] !== 0xff || body[1] !== 0xd8) return undefined
  for (let i = 2; i + 9 < body.length;) {
    if (body[i] !== 0xff) return undefined
    const marker = body[i + 1], length = body.readUInt16BE(i + 2)
    if (marker >= 0xc0 && marker <= 0xc2) return {height: body.readUInt16BE(i + 5), width: body.readUInt16BE(i + 7)}
    i += 2 + length
  }
  return undefined
}
