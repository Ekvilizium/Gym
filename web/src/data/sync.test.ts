import 'fake-indexeddb/auto'
import {beforeEach, describe, expect, it} from 'vitest'
import {deleteDb} from './db'
import {Store} from './store'
import {ApiError, Sync, type Api, type SyncResponse} from './sync'
import type {Workout} from '../domain/types'

/** Сервер в памяти с той же семантикой, что server/src/app.ts (ревизии, mid, курсор). */
class FakeServer {
  rows = new Map<string, {kind: any; id: string; rev: number; data: any; seq: number; mid: string}>()
  seq = 0; calls = 0; uploads: string[] = []
  fail: null | 'network' | 'expired' | 'after-commit' = null
  api(): Api {
    return {
      sync: async body => {
        this.calls++
        if (this.fail === 'network') throw new TypeError('Failed to fetch')
        if (this.fail === 'expired') throw new ApiError(401, 'expired')
        const res: SyncResponse = {applied: [], conflicts: [], rejected: [], changes: [], more: false, cursor: body.since}
        for (const c of body.push as any[]) {
          const key = c.kind + '/' + c.id, cur = this.rows.get(key)
          if (c.data && c.data.bad) { res.rejected.push({kind: c.kind, id: c.id}); continue }
          if (cur?.mid === c.mid) res.applied.push({kind: c.kind, id: c.id, rev: cur!.rev})
          else if ((cur?.rev ?? 0) !== c.base) res.conflicts.push({kind: c.kind, id: c.id, rev: cur?.rev ?? 0, data: cur?.data ?? null})
          else {
            const row = {kind: c.kind, id: c.id, rev: (cur?.rev ?? 0) + 1, data: structuredClone(c.data), seq: ++this.seq, mid: c.mid}
            this.rows.set(key, row); res.applied.push({kind: c.kind, id: c.id, rev: row.rev})
          }
        }
        if (this.fail === 'after-commit') { this.fail = null; throw new TypeError('connection lost') }
        const feed = [...this.rows.values()].filter(r => r.seq > body.since).sort((a, b) => a.seq - b.seq)
        res.changes = feed.slice(0, 3).map(({mid, ...r}) => structuredClone(r))
        res.more = feed.length > 3
        res.cursor = res.changes.at(-1)?.seq ?? body.since
        return res
      },
      upload: async id => { if (this.fail === 'network') throw new TypeError('offline'); this.uploads.push(id) },
    }
  }
}
const workout = (date: string, weight = 80): Workout => ({date, name: 'Верх', finished: false,
  items: [{id: 'i', exerciseId: 'bench', name: 'Жим', reps: '6–8', sets: [{done: true, weight, reps: 8}]}]})
let n = 0
const account = () => 'acc-' + ++n
async function device(server: FakeServer, id: string, online = {value: true}) {
  const store = await Store.open(id)
  const sync = new Sync(store, server.api(), () => online.value)
  return {store, sync, online}
}

describe('локальное хранилище', () => {
  it('правка сразу видна и переживает перезапуск приложения', async () => {
    const id = account()
    const store = await Store.open(id)
    void store.put('workout', 'w1', workout('2026-12-29'))
    expect(store.get('workout', 'w1')?.date).toBe('2026-12-29')
    await store.flush(); store.close()
    const reopened = await Store.open(id)
    expect(reopened.get('workout', 'w1')?.items[0].sets[0].weight).toBe(80)
    expect(reopened.dirtyCount()).toBe(1)
  })
  it('базы разных аккаунтов изолированы', async () => {
    const a = await Store.open(account()), b = await Store.open(account())
    await a.put('pref', 'profile', {name: 'А'})
    expect(b.get('pref', 'profile')).toBeUndefined()
    expect(b.all()).toHaveLength(0)
  })
  it('список стабилен между изменениями и обновляется после них', async () => {
    const store = await Store.open(account())
    await store.put('body', '2026-12-01', {date: '2026-12-01', weight: 80})
    const first = store.list('body')
    expect(store.list('body')).toBe(first)
    const version = store.getVersion()
    await store.put('body', '2026-12-01', {date: '2026-12-01', weight: 80})    // без изменений
    expect(store.getVersion()).toBe(version)
    await store.put('body', '2026-12-02', {date: '2026-12-02', weight: 79})
    expect(store.list('body')).not.toBe(first)
    expect(store.list('body')).toHaveLength(2)
  })
  it('запись, созданная и удалённая до отправки, не уходит на сервер', async () => {
    const store = await Store.open(account())
    await store.put('body', 'x', {date: '2026-12-01'}); await store.put('body', 'x', null)
    expect(store.dirtyCount()).toBe(0)
  })
})

describe('синхронизация', () => {
  let server: FakeServer
  beforeEach(() => { server = new FakeServer() })

  it('отправляет правки и получает подтверждение', async () => {
    const d = await device(server, account())
    void d.store.put('workout', 'w1', workout('2026-12-29'))
    await d.sync.run()
    expect(server.rows.get('workout/w1')?.rev).toBe(1)
    expect(d.store.dirtyCount()).toBe(0)
    expect(d.sync.getStatus()).toMatchObject({state: 'synced', pending: 0})
  })
  it('офлайн: правки копятся на устройстве и уходят после появления сети', async () => {
    const id = account(), online = {value: false}
    const d = await device(server, id, online)
    void d.store.put('workout', 'w1', workout('2026-12-29'))
    void d.store.put('body', '2026-12-29', {date: '2026-12-29', weight: 80})
    await d.sync.run()
    expect(d.sync.getStatus()).toMatchObject({state: 'offline', pending: 2})
    expect(server.calls).toBe(0)
    // Перезапуск приложения без сети: очередь на месте.
    await d.store.flush(); d.sync.stop(); d.store.close()
    const again = await device(server, id, online)
    expect(again.store.dirtyCount()).toBe(2)
    online.value = true
    await again.sync.run()
    expect(server.rows.size).toBe(2)
    expect(again.sync.getStatus().state).toBe('synced')
  })
  it('потеря ответа после записи на сервере не создаёт дубль', async () => {
    const d = await device(server, account())
    void d.store.put('workout', 'w1', workout('2026-12-29'))
    server.fail = 'after-commit'
    await d.sync.run()
    expect(d.sync.getStatus().state).toBe('error')
    expect(d.store.dirtyCount()).toBe(1)
    await d.sync.run()
    expect(server.rows.get('workout/w1')?.rev).toBe(1)        // повтор с тем же mid, ревизия не выросла
    expect(d.store.dirtyCount()).toBe(0)
  })
  it('второе устройство получает изменения постранично', async () => {
    const id = account()
    const phone = await device(server, id)
    for (let i = 1; i <= 8; i++) void phone.store.put('body', '2026-12-0' + i, {date: '2026-12-0' + i, weight: 80 + i})
    await phone.sync.run()
    const laptop = await device(server, id + '-laptop'); (laptop.store as any).account = id
    await laptop.sync.run()
    expect(laptop.store.list('body')).toHaveLength(8)
    expect(laptop.store.dirtyCount()).toBe(0)
  })
  it('правка во время запроса не теряется и уходит следующим проходом', async () => {
    const d = await device(server, account())
    void d.store.put('workout', 'w1', workout('2026-12-29', 80))
    const api = server.api(), original = api.sync
    let edited = false
    ;(d.sync as any).api = {...api, sync: async (body: any) => {
      const result = await original(body)
      if (!edited) { edited = true; void d.store.put('workout', 'w1', workout('2026-12-29', 85)) }
      return result
    }}
    await d.sync.run(); await d.sync.run()
    expect(server.rows.get('workout/w1')).toMatchObject({rev: 2})
    expect(server.rows.get('workout/w1')!.data.items[0].sets[0].weight).toBe(85)
    expect(d.store.dirtyCount()).toBe(0)
  })
  it('конфликт двух устройств: локальная правка побеждает, чужая версия сохраняется копией', async () => {
    const id = account()
    const phone = await device(server, id), laptop = await device(server, id + '-b'); (laptop.store as any).account = id
    void phone.store.put('plan', 'p', {name: 'Исходная', days: []}); await phone.sync.run(); await laptop.sync.run()
    void laptop.store.put('plan', 'p', {name: 'С ноутбука', days: []}); await laptop.sync.run()
    void phone.store.put('plan', 'p', {name: 'С телефона', days: []}); await phone.sync.run()
    expect(server.rows.get('plan/p')).toMatchObject({rev: 3, data: {name: 'С телефона'}})
    expect(phone.sync.getStatus().conflicts).toBe(1)
    const copies = await phone.store.copies()
    expect(copies).toHaveLength(1)
    expect(copies[0].data).toMatchObject({name: 'С ноутбука'})
    await laptop.sync.run()
    expect(laptop.store.get('plan', 'p')?.name).toBe('С телефона')
  })
  it('одинаковая правка на двух устройствах конфликтом не считается', async () => {
    const id = account()
    const a = await device(server, id), b = await device(server, id + '-b'); (b.store as any).account = id
    void a.store.put('pref', 'profile', {name: 'Имя'}); void b.store.put('pref', 'profile', {name: 'Имя'})
    await a.sync.run(); await b.sync.run()
    expect(b.sync.getStatus().conflicts).toBe(0)
    expect(b.store.dirtyCount()).toBe(0)
    expect(await b.store.copies()).toHaveLength(0)
  })
  it('удаление доходит до второго устройства', async () => {
    const id = account()
    const a = await device(server, id), b = await device(server, id + '-b'); (b.store as any).account = id
    void a.store.put('body', 'x', {date: '2026-12-01', weight: 80}); await a.sync.run(); await b.sync.run()
    expect(b.store.list('body')).toHaveLength(1)
    void a.store.put('body', 'x', null); await a.sync.run(); await b.sync.run()
    expect(b.store.list('body')).toHaveLength(0)
    expect(a.store.all()).toHaveLength(0)
  })
  it('отклонённая сервером запись не блокирует остальные и сохраняется в копиях', async () => {
    const d = await device(server, account())
    void d.store.put('pref', 'bad', {bad: true}); void d.store.put('pref', 'good', {ok: true})
    await d.sync.run()
    expect(server.rows.has('pref/good')).toBe(true)
    expect(d.store.dirtyCount()).toBe(0)
    expect((await d.store.copies())[0].data).toEqual({bad: true})
  })
  it('истёкшая сессия: данные остаются на устройстве, статус просит войти', async () => {
    const d = await device(server, account())
    void d.store.put('workout', 'w1', workout('2026-12-29'))
    server.fail = 'expired'
    await d.sync.run()
    expect(d.sync.getStatus()).toMatchObject({state: 'expired', pending: 1})
    expect(d.store.get('workout', 'w1')).toBeDefined()
  })
  it('фото: сначала загружается файл, затем запись о нём', async () => {
    const d = await device(server, account())
    await d.store.saveBlob('m1', new Blob(['x']))
    void d.store.put('photo', 'ph', {date: '2026-12-29', mediaId: 'm1'})
    server.fail = 'network'
    await d.sync.run()
    expect(server.rows.size).toBe(0)
    server.fail = null
    await d.sync.run()
    expect(server.uploads).toEqual(['m1'])
    expect(server.rows.has('photo/ph')).toBe(true)
    await d.sync.run()
    expect(server.uploads).toEqual(['m1'])                  // повторно не загружается
  })
  it('полная сверка после восстановления сервера из старой копии возвращает потерянное', async () => {
    const id = account()
    const d = await device(server, id)
    void d.store.put('workout', 'old', workout('2026-12-01')); await d.sync.run()
    const backup = new Map(server.rows), backupSeq = server.seq
    void d.store.put('workout', 'new', workout('2026-12-29')); void d.store.put('workout', 'old', workout('2026-12-01', 90)); await d.sync.run()
    server.rows = backup; server.seq = backupSeq                // «восстановили вчерашний дамп»
    await d.sync.resync(); await d.sync.run()
    expect(server.rows.has('workout/new')).toBe(true)
    expect(d.store.get('workout', 'new')).toBeDefined()
    expect(d.store.dirtyCount()).toBe(0)
  })
  it('выход: локальную базу аккаунта можно удалить целиком', async () => {
    const id = account()
    const store = await Store.open(id)
    await store.put('pref', 'x', {a: 1}); store.close()
    await deleteDb(id)
    expect((await Store.open(id)).all()).toHaveLength(0)
  })
})
