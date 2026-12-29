import 'fake-indexeddb/auto'
import {describe, expect, it} from 'vitest'
import {adoptLegacy} from './migrate'
import {Store} from './store'

const settings = {active: 'base', rest: 120, plans: [{id: 'base', name: 'Программа', days: [{id: 'd0', name: 'Верх', ex: [{name: 'Жим штанги лёжа', sets: 3, reps: '8'}]}]}]}
const session = (date: string) => ({date, plan: 'base', day: 'd0', name: 'Верх', finished: true, ex: [{name: 'Жим штанги лёжа', sets: 1, reps: '8', rows: [{w: 80, r: 8, done: true}]}]})
const putOldJournal = (owner: string, journal: unknown) => new Promise<void>((resolve, reject) => {
  const request = indexedDB.open('gym-cloud-work', 1)
  request.onupgradeneeded = () => request.result.createObjectStore('accounts')
  request.onsuccess = () => { const tx = request.result.transaction('accounts', 'readwrite'); tx.objectStore('accounts').put(journal, owner); tx.oncomplete = () => { request.result.close(); resolve() }; tx.onerror = () => reject(tx.error) }
})
let n = 0
const account = () => 'acct-' + ++n

describe('перенос дневника версии 29', () => {
  it('пустой аккаунт: ничего не переносит и не создаёт базу старой версии', async () => {
    const owner = account(), store = await Store.open(owner)
    expect(await adoptLegacy(store, owner)).toBe(0)
    expect(store.all()).toHaveLength(0)
    expect((await indexedDB.databases()).some(db => db.name === 'gym-cloud-work')).toBe(false)
  })

  it('серверные копии превращаются в записи, копии помечаются удалёнными', async () => {
    const owner = account(), store = await Store.open(owner)
    store.merge([
      {kind: 'pref', id: 'legacy-v3', rev: 1, data: {legacy: settings, legacyKey: '@settings'}},
      {kind: 'workout', id: 'v3-abc', rev: 1, data: {legacy: session('2026-12-11'), legacyKey: '2026-12-11|base|d0'}},
    ], 2)
    expect(await adoptLegacy(store, owner)).toBe(1)
    const workouts = store.list('workout')
    expect(workouts).toHaveLength(1)
    expect(workouts[0].data.items[0].sets[0].weight).toBe(80)
    expect(store.list('plan')).toHaveLength(1)
    expect(store.get('pref', 'training')).toMatchObject({activePlan: 'base', rest: 120})
    expect(store.get('workout', 'v3-abc')).toBeUndefined()
    // повтор ничего не меняет
    const before = store.all().length
    expect(await adoptLegacy(store, owner)).toBe(0)
    expect(store.all().length).toBe(before)
  })

  it('локальный журнал с неотправленными правками переносится один раз и не перезаписывает новые данные', async () => {
    const owner = account(), store = await Store.open(owner)
    await store.put('pref', 'training', {rest: 45})
    await putOldJournal(owner, {generation: 1, base: {'@settings': {revision: 1, value: settings}}, pending: [{id: 'p', records: [{key: '2026-12-20|base|d0', revision: 0, value: session('2026-12-20')}]}]})
    expect(await adoptLegacy(store, owner)).toBe(1)
    expect(store.get('pref', 'training')).toEqual({rest: 45})          // настройки новой версии не тронуты
    expect(store.list('workout')).toHaveLength(1)
    expect(store.dirtyCount()).toBeGreaterThan(0)                       // уйдёт на сервер
    const id = store.list('workout')[0].id
    await store.put('workout', id, null)                               // пользователь удалил — перенос не воскрешает
    expect(await adoptLegacy(store, owner)).toBe(0)
    expect(store.list('workout')).toHaveLength(0)
  })

  it('чужой журнал не подхватывается', async () => {
    const owner = account(), store = await Store.open(owner)
    await putOldJournal('someone-else', {generation: 1, base: {'2026-12-20|base|d0': {revision: 1, value: session('2026-12-20')}}, pending: []})
    expect(await adoptLegacy(store, owner)).toBe(0)
    expect(store.list('workout')).toHaveLength(0)
  })
})
