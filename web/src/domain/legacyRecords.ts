// Сборка дневника версии 3 из записей версии 29 (`@settings` и `дата|программа|день`).
// Используется при переносе: серверные копии из миграции 0002 и локальный журнал старой версии в браузере.
import {fromV3, type Imported} from './legacy'

export type LegacyEntry = {key: string; value: unknown}
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)

/** Возвращает undefined, если переносить нечего. Бросает ошибку, если данные повреждены. */
export function importLegacyRecords(entries: LegacyEntry[]): Imported | undefined {
  let settings: Record<string, unknown> = {}
  const sessions: Record<string, unknown> = {}
  for (const {key, value} of entries) {
    if (!isObj(value)) continue                       // удалённая запись
    if (key === '@settings') settings = value
    else if (/^\d{4}-\d{2}-\d{2}\|/.test(key)) sessions[key] = value
  }
  if (!Object.keys(settings).length && !Object.keys(sessions).length) return undefined
  return fromV3({...settings, version: 3, plans: Array.isArray(settings.plans) ? settings.plans : [], sessions})
}

/** Локальный журнал версии 29: подтверждённая база + неотправленные правки по порядку. */
export function projectJournal(journal: unknown): LegacyEntry[] {
  if (!isObj(journal) || !isObj(journal.base)) return []
  const state = new Map<string, unknown>()
  for (const [key, entry] of Object.entries(journal.base)) if (isObj(entry)) state.set(key, entry.value)
  for (const patch of Array.isArray(journal.pending) ? journal.pending : []) {
    if (!isObj(patch) || !Array.isArray(patch.records)) continue
    for (const record of patch.records) if (isObj(record) && typeof record.key === 'string') state.set(record.key, record.value)
  }
  return [...state].map(([key, value]) => ({key, value}))
}
