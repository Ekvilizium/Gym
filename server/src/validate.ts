// Структурная проверка входящих записей. Цель — не дать положить в базу мусор или гигантские
// документы; предметная логика живёт на клиенте (offline-first) и проверяется его тестами.

export const KINDS = ['workout', 'plan', 'exercise', 'body', 'photo', 'pref', 'day'] as const
export type Kind = (typeof KINDS)[number]

const ID = /^[A-Za-z0-9_.:@|-]{1,96}$/
const DATE = /^\d{4}-\d{2}-\d{2}$/
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

type Obj = Record<string, unknown>
const obj = (v: unknown): v is Obj => v !== null && typeof v === 'object' && !Array.isArray(v)
const str = (v: unknown, max: number) => typeof v === 'string' && v.length <= max
const num = (v: unknown) => typeof v === 'number' && Number.isFinite(v)
const optional = (v: unknown, test: (v: unknown) => boolean) => v === undefined || v === null || test(v)

export const isUuid = (v: unknown): v is string => typeof v === 'string' && UUID.test(v)
export const isKind = (v: unknown): v is Kind => typeof v === 'string' && (KINDS as readonly string[]).includes(v)
export const isId = (v: unknown): v is string => typeof v === 'string' && ID.test(v)

function sets(v: unknown) {
  return Array.isArray(v) && v.length <= 60 && v.every(row =>
    obj(row) && typeof row.done === 'boolean' &&
    ['weight', 'reps', 'rir', 'rpe', 'seconds', 'distance', 'at'].every(k => optional(row[k], num)) &&
    optional(row.kind, k => str(k, 16)))
}
function items(v: unknown, withSets: boolean) {
  return Array.isArray(v) && v.length <= 80 && v.every(item =>
    obj(item) && str(item.id, 64) && str(item.name, 200) && optional(item.exerciseId, x => str(x, 200)) &&
    (!withSets || sets(item.sets)))
}

const checks: Record<Kind, (d: Obj) => boolean> = {
  workout: d => 'legacy' in d
    ? obj(d.legacy)
    : str(d.date, 10) && DATE.test(d.date as string) && str(d.name, 200) && typeof d.finished === 'boolean' &&
      optional(d.startedAt, num) && optional(d.endedAt, num) && items(d.items, true),
  plan: d => str(d.name, 200) && Array.isArray(d.days) && d.days.length <= 31 &&
    d.days.every(day => obj(day) && str(day.id, 64) && str(day.name, 200) && items(day.items, false)),
  exercise: d => str(d.name, 200) && str(d.primary, 40),
  body: d => str(d.date, 10) && DATE.test(d.date as string),
  photo: d => str(d.date, 10) && DATE.test(d.date as string) && isUuid(d.mediaId),
  pref: () => true,
  day: d => str(d.date, 10) && DATE.test(d.date as string),
}

export type Change = {mid: string; kind: Kind; id: string; base: number; data: Obj | null}

export function parseChange(raw: unknown): Change | null {
  if (!obj(raw) || !isUuid(raw.mid) || !isKind(raw.kind) || !isId(raw.id)) return null
  if (typeof raw.base !== 'number' || !Number.isSafeInteger(raw.base) || raw.base < 0) return null
  if (raw.data !== null && !obj(raw.data)) return null
  if (raw.data && JSON.stringify(raw.data).length > 350_000) return null
  if (raw.data && !checks[raw.kind](raw.data)) return null
  return {mid: raw.mid, kind: raw.kind, id: raw.id, base: raw.base, data: raw.data as Obj | null}
}
