// Резервные копии формата 4: сборка файла, строгая проверка при чтении, сравнение с дневником
// на устройстве и план импорта. Чистая логика — без хранилища и браузера.
import {normalize} from './exerciseDatabase'
import {isDate, parseBackup, type Draft, type LegacyPhoto} from './legacy'
import type {Kind} from './types'

export const FORMAT = 'gym-next-v4'
export const KINDS: readonly Kind[] = ['workout', 'plan', 'exercise', 'body', 'photo', 'pref', 'day']
export const KIND_LABEL: Record<Kind, string> = {
  workout: 'Тренировки', plan: 'Программы', exercise: 'Свои упражнения', body: 'Замеры',
  photo: 'Фото', pref: 'Настройки', day: 'Питание и самочувствие',
}

export type Item = {kind: Kind; id: string; data: unknown}
export type MediaFile = {mediaId: string; data: string}
export type BackupFile = {format: typeof FORMAT; version: string; created: string; account: string; records: Item[]; photos?: MediaFile[]}
export type Parsed = {
  format: string
  records: Draft[]
  /** Файлы фото формата 4 — по идентификатору медиа. */
  media: MediaFile[]
  /** Фото из старых копий: у них ещё нет записей, их нужно добавить в галерею. */
  legacyPhotos: LegacyPhoto[]
}
export type ImportMode = 'add' | 'replace'

type Obj = Record<string, unknown>
const UNSAFE = new Set(['__proto__', 'constructor', 'prototype'])
const ID = /^[A-Za-z0-9_.:@|-]{1,96}$/
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
const IMAGE = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/
const MAX_LENGTH = 400_000_000
const obj = (v: unknown): v is Obj => v !== null && typeof v === 'object' && !Array.isArray(v)

/** JSON с отсортированными ключами: одинаковые данные дают одинаковую строку независимо от порядка полей. */
export function canonical(value: unknown): string {
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']'
  if (obj(value)) return '{' + Object.keys(value).filter(key => value[key] !== undefined).sort()
    .map(key => JSON.stringify(key) + ':' + canonical(value[key])).join(',') + '}'
  return JSON.stringify(value) ?? 'null'
}
export const sameData = (a: unknown, b: unknown) => canonical(a) === canonical(b)

/** Собирает файл полной копии из живых записей. */
export function buildBackup(records: Item[], meta: {version: string; account: string; created?: string}, photos?: MediaFile[]): BackupFile {
  const file: BackupFile = {
    format: FORMAT, version: meta.version, created: meta.created || new Date().toISOString(), account: meta.account,
    records: records.filter(record => record.data != null).map(({kind, id, data}) => ({kind, id, data})),
  }
  if (photos) file.photos = photos
  return file
}

// ── Строгая проверка ───────────────────────────────────────────────────────────────────
class Invalid extends Error {}
const fail = (where: string, what: string): never => { throw new Invalid(`${where}: ${what}`) }

function safe(value: unknown, where: string, depth = 0): void {
  if (depth > 24) fail(where, 'слишком глубокая вложенность')
  if (Array.isArray(value)) { for (const entry of value) safe(entry, where, depth + 1); return }
  if (obj(value)) {
    for (const [key, entry] of Object.entries(value)) {
      if (UNSAFE.has(key)) fail(where, `недопустимое поле «${key}»`)
      safe(entry, where, depth + 1)
    }
    return
  }
  if (typeof value === 'number' && !Number.isFinite(value)) fail(where, 'некорректное число')
}
const text = (o: Obj, key: string, where: string, required = true) => {
  const value = o[key]
  if (value === undefined && !required) return
  if (typeof value !== 'string' || (required && !value.trim())) fail(where, `поле «${key}» должно быть текстом`)
}
const number = (o: Obj, key: string, where: string, signed = false) => {
  const value = o[key]
  if (value === undefined) return
  if (typeof value !== 'number' || !Number.isFinite(value) || (!signed && value < 0)) fail(where, `поле «${key}» должно быть числом`)
}
const flag = (o: Obj, key: string, where: string, required = false) => {
  if (o[key] === undefined && !required) return
  if (typeof o[key] !== 'boolean') fail(where, `поле «${key}» должно быть «да» или «нет»`)
}
const list = (o: Obj, key: string, where: string, required = true): unknown[] => {
  const value = o[key]
  if (value === undefined && !required) return []
  return Array.isArray(value) ? value : fail(where, `поле «${key}» должно быть списком`)
}
const date = (o: Obj, where: string) => { if (!isDate(o.date)) fail(where, 'некорректная дата') }

function checkItem(raw: unknown, where: string, planned: boolean) {
  if (!obj(raw)) return fail(where, 'упражнение повреждено')
  text(raw, 'id', where); text(raw, 'exerciseId', where); text(raw, 'name', where)
  if (planned) {
    if (!Number.isInteger(raw.sets) || (raw.sets as number) < 1 || (raw.sets as number) > 99) fail(where, 'число подходов должно быть от 1 до 99')
    text(raw, 'reps', where, false)
    return
  }
  const sets = list(raw, 'sets', where)
  if (sets.length > 100) fail(where, 'слишком много подходов')
  sets.forEach((set, i) => {
    const at = `${where}, подход ${i + 1}`
    if (!obj(set)) return fail(at, 'подход повреждён')
    flag(set, 'done', at, true)
    for (const key of ['weight', 'reps', 'rir', 'seconds', 'distance', 'resistance', 'pulse', 'at']) number(set, key, at)
    number(set, 'incline', at, true)
    if (set.kind !== undefined && !['work', 'warmup', 'drop', 'failure'].includes(set.kind as string)) fail(at, 'неизвестный тип подхода')
  })
}

const checks: Record<Kind, (data: Obj, where: string, id: string) => void> = {
  workout(data, where) {
    date(data, where); text(data, 'name', where); flag(data, 'finished', where, true)
    for (const key of ['startedAt', 'endedAt', 'trashedAt']) number(data, key, where)
    list(data, 'items', where).forEach((item, i) => checkItem(item, `${where}, упражнение ${i + 1}`, false))
  },
  plan(data, where) {
    text(data, 'name', where)
    list(data, 'days', where).forEach((day, i) => {
      const at = `${where}, день ${i + 1}`
      if (!obj(day)) return fail(at, 'день повреждён')
      text(day, 'id', at); text(day, 'name', at, false)
      if (typeof day.name !== 'string') fail(at, 'у дня нет названия')
      number(day, 'weekday', at)
      list(day, 'items', at).forEach((item, j) => checkItem(item, `${at}, упражнение ${j + 1}`, true))
    })
  },
  exercise(data, where) {
    text(data, 'name', where); text(data, 'primary', where); text(data, 'equipment', where); text(data, 'mode', where)
    if (list(data, 'secondary', where).some(entry => typeof entry !== 'string')) fail(where, 'поле «secondary» должно быть списком названий')
  },
  body(data, where, id) {
    date(data, where)
    if (data.date !== id) fail(where, 'дата замера не совпадает с идентификатором записи')
    for (const key of ['weight', 'chest', 'waist', 'hips', 'arm', 'thigh', 'calf']) number(data, key, where)
  },
  photo(data, where) {
    date(data, where); text(data, 'note', where, false)
    if (typeof data.mediaId !== 'string' || !UUID.test(data.mediaId)) fail(where, 'некорректная ссылка на файл фото')
  },
  day(data, where, id) {
    date(data, where)
    if (data.date !== id) fail(where, 'дата дня не совпадает с идентификатором записи')
    number(data, 'water', where)
    list(data, 'food', where, false).forEach((food, i) => {
      const at = `${where}, продукт ${i + 1}`
      if (!obj(food)) return fail(at, 'запись повреждена')
      text(food, 'id', at); text(food, 'name', at); text(food, 'meal', at, false)
      for (const key of ['k', 'p', 'f', 'c']) number(food, key, at)
    })
    if (list(data, 'check', where, false).some(entry => typeof entry !== 'number')) fail(where, 'оценки самочувствия должны быть числами')
  },
  pref() { /* раздел настроек — произвольный объект; безопасность ключей уже проверена */ },
}

/** Проверяет разобранный JSON формата 4. Любая повреждённая запись отклоняет файл целиком. */
export function parseV4(data: unknown): Parsed {
  if (!obj(data) || data.format !== FORMAT) throw new Error('Это не файл резервной копии Gym.')
  if (!Array.isArray(data.records)) throw new Error('Файл копии повреждён: в нём нет списка записей.')
  const seen = new Set<string>()
  const records: Draft[] = []
  try {
    data.records.forEach((record, i) => {
      const where = `Запись ${i + 1}`
      if (!obj(record)) return fail(where, 'запись повреждена')
      const {kind, id, data: body} = record
      if (typeof kind !== 'string' || !(KINDS as readonly string[]).includes(kind)) return fail(where, 'неизвестный тип записи')
      if (typeof id !== 'string' || !ID.test(id)) return fail(where, 'некорректный идентификатор')
      const label = `${where} (${KIND_LABEL[kind as Kind].toLowerCase()})`
      if (!obj(body)) return fail(label, 'нет данных')
      safe(body, label)
      if (seen.has(kind + '\u0000' + id)) return fail(label, 'запись встречается дважды')
      seen.add(kind + '\u0000' + id)
      checks[kind as Kind](body, label, id)
      records.push({kind, id, data: body} as Draft)
    })
    const media: MediaFile[] = []
    if (data.photos !== undefined) {
      if (!Array.isArray(data.photos)) fail('Фото', 'список фото повреждён')
      ;(data.photos as unknown[]).forEach((photo, i) => {
        const where = `Фото ${i + 1}`
        if (!obj(photo) || typeof photo.mediaId !== 'string' || !UUID.test(photo.mediaId)) return fail(where, 'некорректный идентификатор')
        if (typeof photo.data !== 'string' || !IMAGE.test(photo.data)) return fail(where, 'файл не является изображением JPEG, PNG или WebP')
        media.push({mediaId: photo.mediaId, data: photo.data})
      })
    }
    return {format: 'Gym Next', records, media, legacyPhotos: []}
  } catch (error) {
    if (error instanceof Invalid) throw new Error('Файл копии повреждён. ' + error.message + '. Ничего не импортировано.')
    throw error
  }
}

/**
 * Свои упражнения из старой копии. Разбор старого формата определяет упражнение по названию через каталог
 * устройства, а своих упражнений из файла там ещё нет — подходы получали временный идентификатор и теряли связь
 * с упражнением, а повторный импорт того же файла видел «отличающиеся» записи. Здесь подходы и пункты программ
 * с названием своего упражнения из файла получают его идентификатор — одинаково при первом и повторном импорте.
 */
function linkCustomExercises(records: Draft[]): Draft[] {
  const own = new Map<string, string>()
  for (const record of records) if (record.kind === 'exercise') own.set(normalize((record.data as {name: string}).name), record.id)
  if (!own.size) return records
  const link = (item: {name: string; exerciseId: string}) => { const id = own.get(normalize(item.name)); if (id) item.exerciseId = id }
  for (const record of records) {
    if (record.kind === 'workout') (record as Draft<'workout'>).data.items.forEach(link)
    if (record.kind === 'plan') (record as Draft<'plan'>).data.days.forEach(day => day.items.forEach(link))
  }
  return records
}

/** Читает текст файла копии любого поддерживаемого формата: Gym Next и все прежние. */
export function readBackup(source: string): Parsed {
  if (source.length > MAX_LENGTH) throw new Error('Файл слишком большой. Попробуй копию без фотографий.')
  let data: unknown
  try { data = JSON.parse(source) } catch { throw new Error('Это не файл резервной копии Gym: не удалось прочитать JSON.') }
  if (obj(data) && data.format === FORMAT) return parseV4(data)
  try {
    const legacy = parseBackup(source)
    return {format: legacy.format, records: linkCustomExercises(legacy.records), media: [], legacyPhotos: legacy.photos}
  } catch (error) {
    if (error instanceof Error && error.message === FORMAT) return parseV4(data)
    if (error instanceof Error && error.message.startsWith('Некорректное поле')) throw new Error('Файл копии повреждён. ' + error.message + '. Ничего не импортировано.')
    throw error
  }
}

// ── Сравнение и план импорта ───────────────────────────────────────────────────────────
export type Lookup = (kind: Kind, id: string) => unknown | undefined
export type Preview = {
  total: number; fresh: number; same: number; different: number
  kinds: {kind: Kind; label: string; total: number; fresh: number; same: number; different: number}[]
}
/** Что произойдёт при импорте: сколько записей новых, уже есть и отличается. */
export function preview(records: Item[], local: Lookup): Preview {
  const kinds = new Map<Kind, Preview['kinds'][number]>()
  const result: Preview = {total: records.length, fresh: 0, same: 0, different: 0, kinds: []}
  for (const record of records) {
    const row = kinds.get(record.kind) || {kind: record.kind, label: KIND_LABEL[record.kind], total: 0, fresh: 0, same: 0, different: 0}
    kinds.set(record.kind, row)
    const existing = local(record.kind, record.id)
    const state = existing == null ? 'fresh' : sameData(existing, record.data) ? 'same' : 'different'
    row.total++; row[state]++; result[state]++
  }
  result.kinds = KINDS.flatMap(kind => kinds.get(kind) || [])
  return result
}

/** Записи одного дня и разделы настроек дополняются по полям: недостающее добавляется, своё не трогается. */
const FILLABLE: readonly Kind[] = ['pref', 'body', 'day']

export type ImportPlan = {
  /** Что записать в дневник. */
  write: Item[]
  /** Текущие версии записей, которые будут перезаписаны, — для «копии до импорта». */
  replaced: Item[]
  added: number; filled: number; overwritten: number; kept: number
}
/**
 * «Добавить недостающее» (add): пишутся только отсутствующие записи; в настройках, замерах и днях
 * дополняются отсутствующие поля, а существующие значения остаются как были.
 * «Заменить совпадающие» (replace): отличающиеся записи берутся из файла.
 */
export function planImport(records: Item[], local: Lookup, mode: ImportMode): ImportPlan {
  const plan: ImportPlan = {write: [], replaced: [], added: 0, filled: 0, overwritten: 0, kept: 0}
  for (const record of records) {
    const existing = local(record.kind, record.id)
    if (existing == null) { plan.write.push(record); plan.added++; continue }
    if (sameData(existing, record.data)) { plan.kept++; continue }
    if (mode === 'replace') {
      plan.replaced.push({kind: record.kind, id: record.id, data: existing})
      plan.write.push(record); plan.overwritten++
      continue
    }
    if (FILLABLE.includes(record.kind) && obj(existing) && obj(record.data)) {
      const merged = {...record.data, ...existing}
      if (!sameData(merged, existing)) { plan.write.push({kind: record.kind, id: record.id, data: merged}); plan.filled++; continue }
    }
    plan.kept++
  }
  return plan
}
