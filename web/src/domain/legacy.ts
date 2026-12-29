// Чтение дневников прежних форматов (Gym 29 и раньше) и превращение их в записи формата 4.
// Поддерживаются: полный архив `gym-full-v1`, «голый» дневник версии 3, архив фото `gym-photos-v1`
// и плоский формат версии 2. Проверка строгая: чужой или повреждённый файл не должен частично
// попасть в дневник.
import {identity, normalize} from './exerciseDatabase'
import type {Body, CustomExercise, DataOf, DayLog, Food, Gym, Kind, Plan, PlanItem, Prefs, SetEntry, Workout, WorkoutItem} from './types'

type Obj = Record<string, any>
export type Draft<K extends Kind = Kind> = {kind: K; id: string; data: DataOf[K]}
export type LegacyPhoto = {id: string; date: string; data: string}
export type Imported = {records: Draft[]; photos: LegacyPhoto[]; activePlan?: string; counts: Record<string, number>}

const UNSAFE = new Set(['__proto__', 'constructor', 'prototype'])
const obj = (v: unknown): v is Obj => v !== null && typeof v === 'object' && !Array.isArray(v)
export const isDate = (v: unknown): v is string => {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false
  const stamp = Date.parse(v)
  return Number.isFinite(stamp) && new Date(stamp).toISOString().slice(0, 10) === v
}
function safe(value: unknown, depth = 0): boolean {
  if (depth > 24) return false
  if (Array.isArray(value)) return value.every(v => safe(v, depth + 1))
  if (obj(value)) return Object.entries(value).every(([key, v]) => !UNSAFE.has(key) && safe(v, depth + 1))
  return typeof value !== 'number' || Number.isFinite(value)
}
const fail = (path: string): never => { throw new Error('Некорректное поле: ' + path) }
/** «62,5» → 62.5; пустое → undefined; мусор → ошибка. */
function num(raw: unknown, path: string, signed = false): number | undefined {
  if (raw === undefined || raw === null || raw === '') return undefined
  const value = typeof raw === 'string' ? Number(raw.trim().replace(',', '.')) : raw
  if (typeof value !== 'number' || !Number.isFinite(value) || (!signed && value < 0)) return fail(path)
  return value
}
const str = (raw: unknown, max = 400) => (typeof raw === 'string' && raw.trim() ? raw.slice(0, max) : undefined)
const clean = <T extends Obj>(o: T): T => { for (const key of Object.keys(o)) if (o[key] === undefined) delete o[key]; return o }
const slug = (s: string) => s.replace(/[^A-Za-z0-9_.:@|-]/g, '_').slice(0, 60) || 'x'
/** Детерминированный id: повторный импорт того же файла обновляет те же записи, а не плодит дубли. */
function stableId(prefix: string, key: string) {
  let a = 0x811c9dc5, b = 0x1b873593
  for (let i = 0; i < key.length; i++) {
    a = Math.imul(a ^ key.charCodeAt(i), 0x01000193); b = Math.imul(b ^ key.charCodeAt(i), 0x85ebca6b) + a
  }
  return prefix + '-' + (a >>> 0).toString(36) + (b >>> 0).toString(36)
}

function planItem(raw: Obj, path: string): PlanItem {
  if (typeof raw.name !== 'string' || !raw.name.trim()) fail(path + '.name')
  const sets = num(raw.sets, path + '.sets') ?? 3
  if (!Number.isInteger(sets) || sets < 1 || sets > 30) fail(path + '.sets')
  const mode = ['strength', 'body', 'cardio', 'time', 'interval'].includes(raw.mode) ? raw.mode : undefined
  const strategy = ['weight', 'reps', 'manual'].includes(raw.strategy) ? raw.strategy : undefined
  return clean({
    id: str(raw.id, 64) || stableId('i', path), exerciseId: identity(raw.name), name: raw.name.trim().slice(0, 200),
    sets, reps: str(raw.reps, 40) || '8–12', mode, seconds: num(raw.seconds, path + '.seconds'),
    superset: str(raw.superset, 64), priority: num(raw.priority, path), required: raw.required === true ? true : undefined,
    target: num(raw.target, path), reserve: num(raw.reserve, path), rest: num(raw.rest, path + '.rest'),
    warmups: num(raw.warmups, path), alternate: str(raw.alternate, 200), strategy, step: num(raw.step, path),
  })
}

function setEntry(raw: Obj, path: string): SetEntry {
  if (typeof raw.done !== 'boolean') fail(path + '.done')
  const kind = ['warmup', 'drop', 'failure'].includes(raw.kind) ? raw.kind : undefined
  return clean({
    done: raw.done, kind, weight: num(raw.w, path + '.w'), reps: num(raw.r, path + '.r'), rir: num(raw.rir, path + '.rir'),
    seconds: num(raw.seconds, path), distance: num(raw.distance, path), resistance: num(raw.resistance, path),
    incline: num(raw.incline, path, true), pulse: num(raw.pulse, path), at: num(raw.logged, path),
  })
}

export function workoutFromV3(key: string, raw: Obj): Workout {
  if (!isDate(raw.date) || typeof raw.finished !== 'boolean' || !Array.isArray(raw.ex)) fail('sessions.' + key)
  const [, planFromKey, dayFromKey] = key.split('|')
  const dayId = str(raw.source, 64) && raw.source !== 'free' ? raw.source : str(raw.day, 64) || dayFromKey
  const items: WorkoutItem[] = raw.ex.map((ex: Obj, i: number) => {
    const path = `sessions.${key}.ex[${i}]`
    if (!obj(ex) || !Array.isArray(ex.rows)) fail(path)
    const {sets: _count, ...base} = planItem({...ex, sets: Math.max(1, Math.min(30, ex.rows.length || 1))}, path)
    return clean({...base, id: str(ex.id, 64) || stableId('i', path), note: str(ex.note, 2000),
      sets: ex.rows.map((row: Obj, j: number) => (obj(row) ? setEntry(row, `${path}.rows[${j}]`) : fail(path)))})
  })
  return clean({
    date: raw.date, name: str(raw.name, 200) || 'Тренировка', finished: raw.finished,
    planId: str(raw.plan, 64) || planFromKey, dayId: dayId?.startsWith('run-') ? undefined : dayId,
    source: raw.source === 'free' ? 'free' : undefined,
    startedAt: num(raw.startedAt, key), endedAt: num(raw.endedAt, key), originalDate: isDate(raw.originalDate) ? raw.originalDate : undefined,
    note: str(raw.note, 4000), gym: str(raw.gym, 80), phase: str(raw.phase, 80), items,
  })
}

function planFromV3(raw: Obj, path: string): Plan {
  if (typeof raw.id !== 'string' || !raw.id || typeof raw.name !== 'string' || !Array.isArray(raw.days)) fail(path)
  return clean({
    name: raw.name.slice(0, 200), revision: num(raw.revision, path),
    days: raw.days.map((day: Obj, i: number) => {
      const label = `${path}.days[${i}]`
      if (!obj(day) || typeof day.id !== 'string' || !day.id || typeof day.name !== 'string' || !Array.isArray(day.ex)) fail(label)
      const weekday = num(day.weekday, label, true)
      return clean({id: day.id.slice(0, 64), name: day.name.slice(0, 200), focus: str(day.focus, 200),
        weekday: weekday !== undefined && weekday >= 0 && weekday <= 6 ? weekday : undefined,
        items: day.ex.map((ex: Obj, j: number) => (obj(ex) ? planItem(ex, `${label}.ex[${j}]`) : fail(label)))})
    }),
  })
}

/**
 * Свои упражнения из старого дневника. Разбор старого формата определяет упражнение по названию через каталог
 * устройства, а своих упражнений из файла там ещё нет — подходы получали временный идентификатор и теряли связь
 * с упражнением, а повторный импорт того же файла видел «отличающиеся» записи. Поэтому подходы и пункты программ
 * с названием своего упражнения из файла получают его идентификатор — одинаково при импорте файла, повторном импорте и при переносе дневника с сервера.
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

/** Раскладывает дневник версии 3 на записи формата 4. Ничего не теряет молча: всё, что есть в файле, получает запись. */
export function fromV3(state: unknown): Imported {
  if (!obj(state) || state.version !== 3 || !safe(state)) return fail('version')
  if (!Array.isArray(state.plans) || !obj(state.sessions)) return fail('plans')
  const records: Draft[] = []
  const add = <K extends Kind>(kind: K, id: string, data: DataOf[K]) => { records.push({kind, id: slug(id), data} as Draft) }
  const training: Obj = obj(state.training) ? state.training : {}

  state.plans.forEach((plan: Obj, i: number) => obj(plan) ? add('plan', plan.id, planFromV3(plan, `plans[${i}]`)) : fail(`plans[${i}]`))
  ;(Array.isArray(training.versions) ? training.versions : []).forEach((plan: Obj, i: number) => {
    if (!obj(plan) || typeof plan.id !== 'string') return
    add('plan', stableId('ver', plan.id + ':' + (plan.revision ?? i)), {...planFromV3(plan, `versions[${i}]`), versionOf: slug(plan.id), archivedAt: 0})
  })
  for (const [key, session] of Object.entries(state.sessions)) {
    if (!obj(session)) return fail('sessions.' + key)
    add('workout', stableId('w', key), workoutFromV3(key, session))
  }
  for (const [key, session] of Object.entries(obj(training.trash) ? training.trash : {})) {
    if (obj(session) && isDate(session.date)) add('workout', stableId('w', key), {...workoutFromV3(key, session), trashedAt: 1})
  }

  // Вес и замеры в формате 3 лежали в двух списках — сводим в одну запись на дату.
  const body = new Map<string, Body>()
  ;(Array.isArray(state.body) ? state.body : []).forEach((entry: Obj, i: number) => {
    if (!obj(entry) || !isDate(entry.date)) return fail(`body[${i}]`)
    body.set(entry.date, clean({...body.get(entry.date), date: entry.date, weight: num(entry.w, `body[${i}].w`)}))
  })
  ;(Array.isArray(state.measurements) ? state.measurements : []).forEach((entry: Obj, i: number) => {
    if (!obj(entry) || !isDate(entry.date)) return fail(`measurements[${i}]`)
    const path = `measurements[${i}]`
    body.set(entry.date, clean({...body.get(entry.date), date: entry.date,
      weight: num(entry.weight, path) ?? body.get(entry.date)?.weight, chest: num(entry.chest, path), waist: num(entry.waist, path),
      hips: num(entry.hips, path), arm: num(entry.arm, path), thigh: num(entry.thigh, path), calf: num(entry.calf, path)}))
  })
  for (const entry of body.values()) add('body', entry.date, entry)

  const days = new Map<string, DayLog>()
  const day = (date: string) => days.get(date) || (days.set(date, {date}), days.get(date)!)
  ;(Array.isArray(state.food) ? state.food : []).forEach((entry: Obj, i: number) => {
    if (!obj(entry) || !isDate(entry.date) || typeof entry.name !== 'string') return fail(`food[${i}]`)
    const path = `food[${i}]`
    const food: Food = clean({id: str(entry.id, 64) || stableId('f', path + entry.name), name: entry.name.slice(0, 200), meal: str(entry.meal, 40),
      k: num(entry.k, path), p: num(entry.p, path), f: num(entry.f, path), c: num(entry.c, path)})
    ;(day(entry.date).food ||= []).push(food)
  })
  for (const [date, ml] of Object.entries(obj(state.water) ? state.water : {}))
    if (isDate(date)) day(date).water = num(ml, 'water.' + date)
  for (const [date, answers] of Object.entries(obj(training.check) ? training.check : {}))
    if (isDate(date) && Array.isArray(answers)) day(date).check = answers.slice(0, 5).map(Number).map(n => (Number.isFinite(n) ? n : 0))
  for (const entry of days.values()) add('day', entry.date, clean(entry))

  ;(Array.isArray(training.custom) ? training.custom : []).forEach((item: Obj) => {
    if (!obj(item) || typeof item.name !== 'string' || typeof item.id !== 'string') return
    const data: CustomExercise = {name: item.name.slice(0, 200), primary: str(item.primary, 40) || 'Другие',
      secondary: Array.isArray(item.secondary) ? item.secondary.filter((x: unknown) => typeof x === 'string').slice(0, 12) : [],
      equipment: str(item.equipment, 40) || 'other', mode: ['body', 'strength', 'time', 'cardio', 'interval'].includes(item.mode) ? item.mode : 'strength'}
    add('exercise', item.id, data)
  })

  const pref = <K extends keyof Prefs>(id: K, data: Prefs[K]) => { if (Object.keys(clean(data as Obj)).length) add('pref', id, data as Record<string, unknown>) }
  const activePlan = str(state.active, 64)
  pref('training', {rest: num(state.rest, 'rest'), signal: typeof training.signal === 'boolean' ? training.signal : undefined,
    mode: ['legacy', 'fixed', 'cycle', 'adaptive'].includes(training.mode) ? training.mode : undefined, goal: num(training.goal, 'goal'),
    auto: typeof training.auto === 'boolean' ? training.auto : undefined, activePlan: activePlan && slug(activePlan),
    steps: obj(training.steps) ? training.steps : undefined, cycle: str(training.cycle, 2000), start: isDate(training.start) ? training.start : undefined})
  if (Array.isArray(training.gyms) && training.gyms.length) pref('gyms', {current: num(training.gym, 'gym') || 0,
    list: training.gyms.filter(obj).map((g: Obj): Gym => ({name: str(g.name, 80) || 'Зал', bar: num(g.bar, 'gym') ?? 20,
      plates: Array.isArray(g.plates) ? g.plates.map(Number).filter((n: number) => n > 0) : [], equipment: Array.isArray(g.equipment) ? g.equipment.filter((x: unknown) => typeof x === 'string') : [],
      excluded: typeof g.excluded === 'string' ? g.excluded : '', step: num(g.step, 'gym') ?? 1, max: num(g.max, 'gym') ?? 50, machines: obj(g.machines) ? g.machines : {}}))})
  if (obj(training.calendar)) pref('calendar', {planned: Object.fromEntries(Object.entries(training.calendar).filter(([date, list]) => isDate(date) && Array.isArray(list)))} as Prefs['calendar'])
  if (obj(state.profile)) pref('profile', {name: str(state.profile.name, 80), goal: str(state.profile.goal, 400), height: num(state.profile.height, 'profile.height')})
  if (state.theme === 'light' || state.theme === 'dark') pref('appearance', {theme: state.theme})
  if (obj(state.nutritionGoals)) pref('nutrition', {k: num(state.nutritionGoals.k, 'goals'), p: num(state.nutritionGoals.p, 'goals'), f: num(state.nutritionGoals.f, 'goals'), c: num(state.nutritionGoals.c, 'goals')})

  const photos: LegacyPhoto[] = (Array.isArray(state.progressPhotos) ? state.progressPhotos : [])
    .filter((p: Obj) => obj(p) && isDate(p.date) && typeof p.data === 'string' && /^data:image\/(jpeg|png|webp|gif);base64,/.test(p.data))
    .map((p: Obj, i: number) => ({id: str(p.id, 64) || 'photo-' + i, date: p.date, data: p.data}))
  const counts: Record<string, number> = {}
  for (const record of records) counts[record.kind] = (counts[record.kind] || 0) + 1
  return {records: linkCustomExercises(records), photos, activePlan, counts}
}

/** Формат версии 2: плоские ключи «дата|номер дня» → «упражнение-подход-(w|r|done)». */
function fromV2(state: Obj): Obj {
  const sessions: Obj = {}
  const days: Obj[] = Array.isArray(state.days) ? state.days : []
  for (const [key, flat] of Object.entries(state)) {
    const match = /^(\d{4}-\d{2}-\d{2})\|(\d+)$/.exec(key)
    if (!match || !obj(flat) || !isDate(match[1])) continue
    const dayIndex = Number(match[2]), day = days[dayIndex]
    const ex: Obj[] = []
    for (const [cell, value] of Object.entries(flat)) {
      const m = /^(\d+)-(\d+)-(w|r|done)$/.exec(cell)
      if (!m) continue
      const item = (ex[Number(m[1])] ||= {name: day?.ex?.[Number(m[1])]?.name || 'Упражнение ' + (Number(m[1]) + 1), reps: day?.ex?.[Number(m[1])]?.reps, rows: []})
      const row = (item.rows[Number(m[2])] ||= {w: '', r: '', done: false})
      row[m[3]] = m[3] === 'done' ? !!value : value
    }
    const list = ex.filter(Boolean).map(item => ({...item, rows: item.rows.filter(Boolean)}))
    if (list.length) sessions[`${match[1]}|base|d${dayIndex}`] = {date: match[1], plan: 'base', day: 'd' + dayIndex, name: day?.name || 'Тренировка', finished: true, ex: list}
  }
  return {version: 3, active: 'base', rest: 90, body: Array.isArray(state.body) ? state.body : [], sessions,
    plans: days.length ? [{id: 'base', name: 'Моя программа', days: days.map((d, i) => ({id: 'd' + i, name: d?.name || 'День ' + (i + 1), focus: d?.focus, ex: Array.isArray(d?.ex) ? d.ex : []}))}] : []}
}

/** Разбирает текст файла резервной копии любого поддерживаемого формата. */
export function parseBackup(text: string): Imported & {format: string} {
  if (text.length > 80_000_000) throw new Error('Файл слишком большой.')
  let data: unknown
  try { data = JSON.parse(text) } catch { throw new Error('Это не файл резервной копии Gym: не удалось прочитать JSON.') }
  if (!obj(data) || !safe(data)) throw new Error('Это не файл резервной копии Gym.')
  if (data.format === 'gym-next-v4') throw new Error('gym-next-v4')        // обрабатывает вызывающий код
  if (data.format === 'gym-full-v1' && obj(data.state)) {
    const result = fromV3(data.state)
    const extra: LegacyPhoto[] = (Array.isArray(data.photos) ? data.photos : [])
      .filter((p: Obj) => obj(p) && isDate(p.date) && typeof p.data === 'string' && p.data.startsWith('data:image/'))
      .map((p: Obj, i: number) => ({id: str(p.id, 64) || 'photo-x' + i, date: p.date, data: p.data}))
    return {...result, photos: [...result.photos, ...extra], format: 'Gym 29 (полная копия)'}
  }
  if (data.format === 'gym-photos-v1' && Array.isArray(data.photos))
    return {records: [], counts: {}, format: 'Архив фото', photos: data.photos
      .filter((p: Obj) => obj(p) && isDate(p.date) && typeof p.data === 'string' && p.data.startsWith('data:image/'))
      .map((p: Obj, i: number) => ({id: str(p.id, 64) || 'photo-' + i, date: p.date, data: p.data}))}
  if (data.version === 3) return {...fromV3(data), format: 'Gym 29'}
  if (Object.keys(data).some(key => /^\d{4}-\d{2}-\d{2}\|\d+$/.test(key))) return {...fromV3(fromV2(data)), format: 'Gym 2'}
  throw new Error('Это не файл резервной копии Gym.')
}
