import 'fake-indexeddb/auto'
import {beforeEach, describe, expect, it} from 'vitest'
import {Store} from './store'

const memory = new Map<string, string>()
beforeEach(() => {
  memory.clear()
  globalThis.localStorage = {getItem: (k: string) => memory.get(k) ?? null, setItem: (k: string, v: string) => { memory.set(k, v) }, removeItem: (k: string) => { memory.delete(k) },
    clear: () => memory.clear(), key: () => null, length: 0} as Storage
})
let n = 0
const account = () => 'wal-' + ++n
const workout = (sets: number) => ({date: '2026-12-29', name: 'Верх', finished: false, items: [{id: 'a', exerciseId: 'x', name: 'Жим', reps: '8', sets: Array.from({length: sets}, () => ({done: true, weight: 80, reps: 8}))}]})

describe('страховочный журнал правок', () => {
  it('правка сразу лежит в журнале и уходит из него после записи на диск', async () => {
    const id = account(), store = await Store.open(id)
    const saved = store.put('workout', 'w1', workout(1))
    expect(memory.get('gym4:wal:' + id)).toContain('"w1"')            // синхронно, до завершения транзакции
    await saved
    expect(memory.has('gym4:wal:' + id)).toBe(false)
  })

  it('правка, не успевшая на диск, восстанавливается при следующем открытии', async () => {
    const id = account(), first = await Store.open(id)
    await first.put('workout', 'w1', workout(1))
    first.merge([{kind: 'workout', id: 'w1', rev: 1, data: workout(1)}], 1, true)   // сервер подтвердил первую версию
    await first.flush(); first.close()
    // Имитация: второй подход записан в журнал, но приложение закрыли до записи в IndexedDB.
    memory.set('gym4:wal:' + id, JSON.stringify([{kind: 'workout', id: 'w1', rev: 0, data: workout(2), at: Date.now() + 1000, dirty: true, mid: 'lost-mid'}]))
    const second = await Store.open(id)
    expect(second.get('workout', 'w1')!.items[0].sets).toHaveLength(2)
    const raw = second.raw('workout', 'w1')!
    expect(raw.dirty).toBe(true)                                       // уйдёт на сервер
    expect(raw.rev).toBe(1)                                            // от подтверждённой ревизии — без ложного конфликта
    await second.flush(); second.close()
    const third = await Store.open(id)                                 // и теперь уже с диска
    expect(third.get('workout', 'w1')!.items[0].sets).toHaveLength(2)
    expect(memory.has('gym4:wal:' + id)).toBe(false)
  })

  it('устаревшая запись журнала не затирает более новую с диска', async () => {
    const id = account(), first = await Store.open(id)
    await first.put('workout', 'w1', workout(3)); first.close()
    memory.set('gym4:wal:' + id, JSON.stringify([{kind: 'workout', id: 'w1', rev: 0, data: workout(1), at: 1, dirty: true, mid: 'old'}]))
    const second = await Store.open(id)
    expect(second.get('workout', 'w1')!.items[0].sets).toHaveLength(3)
  })

  it('повреждённый журнал не мешает открыть дневник', async () => {
    const id = account()
    memory.set('gym4:wal:' + id, '{не json')
    const store = await Store.open(id)
    expect(store.all()).toHaveLength(0)
  })
})
