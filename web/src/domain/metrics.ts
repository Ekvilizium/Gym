// Расчёты по тренировкам. Чистые функции без доступа к хранилищу — тестируются отдельно.
import {classify, muscleInfo} from './exerciseCatalog'
import {modeOf, timed} from './exerciseMode'
import type {SetEntry, Workout, WorkoutItem} from './types'

/** Гравитрон: вес — это противовес, поэтому в тоннаж, рекорды и подсказки не идёт. */
export const assisted = (name: string) => /^(Подтягивания|Отжимания).*гравитрон/i.test(name)
export const isWork = (set: SetEntry) => set.done && (!set.kind || set.kind === 'work' || set.kind === 'failure')
export const isCounted = (set: SetEntry) => set.done && set.kind !== 'warmup'

/** Тоннаж: только выполненные подходы без разминки. (В версии 29 разминка ошибочно учитывалась.) */
export function volume(workout: Pick<Workout, 'items'>) {
  let total = 0
  for (const item of workout.items) {
    if (assisted(item.name) || timed(item)) continue
    for (const set of item.sets) if (isCounted(set)) total += (set.weight || 0) * (set.reps || 0)
  }
  return total
}
export const setsDone = (workout: Pick<Workout, 'items'>) =>
  workout.items.reduce((n, item) => n + item.sets.filter(set => set.done).length, 0)
export const setsTotal = (workout: Pick<Workout, 'items'>) =>
  workout.items.reduce((n, item) => n + item.sets.length, 0)
export const minutes = (workout: Workout) =>
  workout.endedAt && workout.startedAt ? Math.max(0, Math.round((workout.endedAt - workout.startedAt) / 60000)) : 0

/**
 * Оценка разового максимума по формуле Эпли: вес × (1 + повторы / 30).
 * Считается только для 1–10 повторов: на большем числе повторов формула заметно завышает.
 */
export function epley(weight: number, reps: number) {
  if (!(weight > 0) || !Number.isInteger(reps) || reps < 1 || reps > 10) return 0
  return reps === 1 ? weight : weight * (1 + reps / 30)
}

export function bestSet(item: Pick<WorkoutItem, 'sets' | 'name'>) {
  let best: SetEntry | undefined
  for (const set of item.sets)
    if (isWork(set) && (set.weight || 0) > 0 && (!best || set.weight! > best.weight! ||
      (set.weight === best.weight && (set.reps || 0) > (best.reps || 0)))) best = set
  return best
}

/** Подсказка веса на следующую тренировку: двойная прогрессия по верхней границе диапазона повторов. */
export function suggest(item: {name: string; reps: string; sets: SetEntry[]}, step = 2.5) {
  if (assisted(item.name)) return null
  const rows = item.sets.filter(set => !set.kind || set.kind === 'work')
  const target = Number(item.reps.match(/\d+/g)?.at(-1))
  if (!rows.length || !target || !Number.isFinite(step) || step <= 0 ||
    rows.some(set => !set.done || !(Number(set.weight) > 0) || !(Number(set.reps) > 0))) return null
  const weight = rows[0].weight!
  if (rows.some(set => set.weight !== weight)) return null
  const increase = rows.every(set => set.reps! >= target && (set.rir == null || set.rir >= 1))
  return {weight: Math.round((weight + (increase ? step : 0)) * 100) / 100, increase}
}

export type Finished = Workout & {id: string}
export const finishedOnly = (workouts: Finished[]) =>
  workouts.filter(w => w.finished && !w.trashedAt)
    .sort((a, b) => b.date.localeCompare(a.date) || (b.endedAt || 0) - (a.endedAt || 0))

/** История одного упражнения, от новых к старым. */
export function exerciseHistory(workouts: Finished[], exerciseId: string) {
  const out: {workout: Finished; item: WorkoutItem}[] = []
  for (const workout of finishedOnly(workouts))
    for (const item of workout.items)
      if (item.exerciseId === exerciseId && item.sets.some(set => set.done)) out.push({workout, item})
  return out
}

export type RecordKind = 'weight' | 'e1rm' | 'reps' | 'volume'
export type PersonalRecord = {exerciseId: string; name: string; kind: RecordKind; value: number; date: string; weight?: number; reps?: number}

/** Лучшие результаты по упражнению на момент до даты `before` (не включая). */
export function bests(workouts: Finished[], exerciseId: string, before?: {date: string; id: string}) {
  let weight = 0, e1rm = 0, vol = 0
  const repsAt = new Map<number, number>()
  for (const {workout, item} of exerciseHistory(workouts, exerciseId)) {
    if (before && (workout.date > before.date || workout.id === before.id)) continue
    let itemVolume = 0
    for (const set of item.sets) {
      if (!isWork(set)) continue
      const w = set.weight || 0, r = set.reps || 0
      weight = Math.max(weight, w); e1rm = Math.max(e1rm, epley(w, r)); itemVolume += w * r
      if (r > (repsAt.get(w) || 0)) repsAt.set(w, r)
    }
    vol = Math.max(vol, itemVolume)
  }
  return {weight, e1rm, volume: vol, repsAt}
}

/** Рекорды, установленные в данной тренировке, относительно всей предыдущей истории. */
export function recordsIn(workouts: Finished[], workout: Finished): PersonalRecord[] {
  const out: PersonalRecord[] = []
  for (const item of workout.items) {
    if (assisted(item.name) || timed(item) || !item.sets.some(isWork)) continue
    const prior = bests(workouts, item.exerciseId, workout)
    if (!prior.weight && !prior.repsAt.size) continue      // первое выполнение — не рекорд
    const top = bestSet(item)
    if (top && top.weight! > prior.weight)
      out.push({exerciseId: item.exerciseId, name: item.name, kind: 'weight', value: top.weight!, date: workout.date, weight: top.weight, reps: top.reps})
    else {
      const strongest = Math.max(0, ...item.sets.filter(isWork).map(set => epley(set.weight || 0, set.reps || 0)))
      if (strongest > prior.e1rm + 0.01 && prior.e1rm > 0) {
        const set = item.sets.filter(isWork).find(s => epley(s.weight || 0, s.reps || 0) === strongest)!
        out.push({exerciseId: item.exerciseId, name: item.name, kind: 'e1rm', value: Math.round(strongest * 10) / 10, date: workout.date, weight: set.weight, reps: set.reps})
      } else {
        const more = item.sets.filter(isWork).find(set => (set.weight || 0) > 0 && (set.reps || 0) > (prior.repsAt.get(set.weight!) || Infinity))
        if (more) out.push({exerciseId: item.exerciseId, name: item.name, kind: 'reps', value: more.reps!, date: workout.date, weight: more.weight, reps: more.reps})
      }
    }
  }
  return out
}

/** Тренд силы по четырём последним тренировкам упражнения. */
export function trend(workouts: Finished[], exerciseId: string) {
  const points = exerciseHistory(workouts, exerciseId).map(({workout, item}) => ({
    date: workout.date,
    score: Math.max(0, ...item.sets.filter(isWork).map(set => epley(set.weight || 0, set.reps || 0))),
  })).filter(p => p.score > 0).reverse()
  const recent = points.slice(-4)
  if (recent.length < 4) return {status: 'insufficient' as const, count: recent.length, change: null}
  const baseline = (recent[0].score + recent[1].score) / 2, latest = (recent[2].score + recent[3].score) / 2
  const change = (latest / baseline - 1) * 100
  return {status: change > 2 ? 'up' as const : change < -5 ? 'down' as const : 'steady' as const, count: 4, change: Math.round(change * 10) / 10}
}

export const MUSCLES = ['Грудь', 'Спина', 'Плечи', 'Бицепс', 'Трицепс', 'Предплечья', 'Пресс', 'Ноги', 'Ягодицы', 'Икры', 'Шея'] as const

/** Рабочие подходы по группам мышц; вторичные мышцы получают половину подхода. */
export function muscleLoad(workouts: Finished[], from: string, to: string) {
  const direct = new Map<string, number>(), indirect = new Map<string, number>(), last = new Map<string, string>()
  for (const workout of finishedOnly(workouts)) {
    if (workout.date < from || workout.date > to) continue
    for (const item of workout.items) {
      const count = item.sets.filter(isWork).length
      if (!count) continue
      const info = muscleInfo(item.name)
      direct.set(info.primary, (direct.get(info.primary) || 0) + count)
      if (!last.has(info.primary)) last.set(info.primary, workout.date)
      for (const muscle of info.secondary) if (muscle !== info.primary)
        indirect.set(muscle, (indirect.get(muscle) || 0) + count / 2)
    }
  }
  return {direct, indirect, last}
}

export type Week = {start: string; workouts: number; volume: number; sets: number; minutes: number}
/** Понедельник недели, в которую попадает дата. */
export function weekStart(date: string) {
  const d = new Date(date + 'T00:00:00Z')
  const shift = (d.getUTCDay() + 6) % 7
  return new Date(d.getTime() - shift * 86400000).toISOString().slice(0, 10)
}
export function weekly(workouts: Finished[], weeks: number, end: string): Week[] {
  const last = weekStart(end)
  const out: Week[] = Array.from({length: weeks}, (_, i) => ({
    start: new Date(Date.parse(last) - (weeks - 1 - i) * 7 * 86400000).toISOString().slice(0, 10),
    workouts: 0, volume: 0, sets: 0, minutes: 0,
  }))
  const index = new Map(out.map((week, i) => [week.start, i]))
  for (const workout of finishedOnly(workouts)) {
    const i = index.get(weekStart(workout.date))
    if (i === undefined) continue
    out[i].workouts++; out[i].volume += volume(workout); out[i].sets += setsDone(workout); out[i].minutes += minutes(workout)
  }
  return out
}

export function totals(workouts: Finished[], from: string, to: string, filter?: (item: WorkoutItem, workout: Finished) => boolean) {
  const t = {workouts: 0, sets: 0, reps: 0, volume: 0, minutes: 0, days: new Set<string>(), exercises: new Set<string>(), seconds: 0, distance: 0}
  for (const workout of finishedOnly(workouts)) {
    if (workout.date < from || workout.date > to) continue
    let hit = false
    for (const item of workout.items) {
      if (filter && !filter(item, workout)) continue
      for (const set of item.sets) {
        if (!isCounted(set)) continue
        hit = true; t.sets++; t.reps += set.reps || 0
        if (!assisted(item.name) && !timed(item)) t.volume += (set.weight || 0) * (set.reps || 0)
        t.seconds += set.seconds || 0; t.distance += set.distance || 0
        t.exercises.add(item.exerciseId)
      }
    }
    if (hit) { t.workouts++; t.days.add(workout.date); if (!filter) t.minutes += minutes(workout) }
  }
  return t
}

export const groupOf = (item: {name: string}) => classify(item.name)
export {modeOf, timed}
