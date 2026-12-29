// Перенос дневника из версии 29. Источники:
//  1) серверные копии, которые миграция 0002 положила в ленту записей (`pref/legacy-v3`, `workout/v3-*`);
//  2) локальный журнал старой версии в этом браузере (IndexedDB `gym-cloud-work`), включая неотправленные правки.
// Правила: ничего не перезаписываем (добавляются только отсутствующие записи), исходные данные не удаляем,
// повторный запуск безопасен — идентификаторы детерминированы.
import {importLegacyRecords, projectJournal, type LegacyEntry} from '../domain/legacyRecords'
import type {Kind} from '../domain/types'
import type {Store} from './store'

const isLegacy = (data: unknown): data is {legacy: unknown; legacyKey: string} =>
  typeof data === 'object' && data !== null && typeof (data as {legacyKey?: unknown}).legacyKey === 'string'

/** Журнал старой версии. Базу не создаём, если её нет, и не изменяем. */
async function readOldJournal(owner: string): Promise<unknown> {
  if (typeof indexedDB === 'undefined') return undefined
  if (indexedDB.databases) {
    const known = await indexedDB.databases().catch(() => [])
    if (!known.some(item => item.name === 'gym-cloud-work')) return undefined
  }
  return new Promise(resolve => {
    const request = indexedDB.open('gym-cloud-work')
    let fresh = false
    request.onupgradeneeded = () => { fresh = true; request.transaction?.abort() }   // базы не было — не оставляем пустую
    request.onerror = () => resolve(undefined)
    request.onblocked = () => resolve(undefined)
    request.onsuccess = () => {
      const db = request.result
      if (fresh || !db.objectStoreNames.contains('accounts')) { db.close(); resolve(undefined); return }
      const read = db.transaction('accounts', 'readonly').objectStore('accounts').get(owner)
      read.onsuccess = () => { db.close(); resolve(read.result) }
      read.onerror = () => { db.close(); resolve(undefined) }
    }
  })
}

/** Возвращает число перенесённых тренировок (0 — переносить было нечего). */
export async function adoptLegacy(store: Store, owner: string): Promise<number> {
  const copies = store.all().filter(record => isLegacy(record.data))
  const entries = new Map<string, unknown>()
  for (const record of copies) { const data = record.data as {legacy: unknown; legacyKey: string}; entries.set(data.legacyKey, data.legacy) }
  const journalDone = store.getMeta<boolean>('legacy-journal')
  if (!journalDone) for (const {key, value} of projectJournal(await readOldJournal(owner)) as LegacyEntry[]) entries.set(key, value)
  if (!entries.size) { if (!journalDone) await store.setMeta('legacy-journal', true); return 0 }

  let imported
  try { imported = importLegacyRecords([...entries].map(([key, value]) => ({key, value}))) }
  catch { return 0 }                                // повреждённые данные остаются как есть; доступен импорт из файла
  const fresh = (imported?.records ?? []).filter(record => !store.raw(record.kind, record.id))
  const items: {kind: Kind; id: string; data: unknown | null}[] = [...fresh]
  // Серверные копии выполнили свою роль; оригиналы остаются в таблицах версии 29.
  for (const record of copies) items.push({kind: record.kind, id: record.id, data: null})
  if (items.length) await store.putMany(items)
  await store.setMeta('legacy-journal', true)
  return fresh.filter(record => record.kind === 'workout').length
}
