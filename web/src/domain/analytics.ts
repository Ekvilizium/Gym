// Аналитика для экранов прогресса. Всё считается за один проход по истории: тренировок могут быть тысячи.
import {modeOf, timed} from './exerciseMode'
import {assisted, epley, finishedOnly, isCounted, isWork, type Finished, type PersonalRecord} from './metrics'
import {shiftDate, type SetEntry, type WorkoutItem} from './types'
import {weekStart} from './metrics'

export type Entry = {workout: Finished; item: WorkoutItem}

/** История всех упражнений разом: exerciseId → выполнения от новых к старым (как `exerciseHistory`). */
export function historyIndex(workouts: Finished[]) {
  const index = new Map<string, Entry[]>()
  for (const workout of finishedOnly(workouts))
    for (const item of workout.items) {
      if (!item.sets.some(set => set.done)) continue
      const list = index.get(item.exerciseId)
      if (list) list.push({workout, item}); else index.set(item.exerciseId, [{workout, item}])
    }
  return index
}

type Best = {weight: number; e1rm: number; repsAt: Map<number, number>}
const emptyBest = (): Best => ({weight: 0, e1rm: 0, repsAt: new Map()})
function absorb(best: Best, item: WorkoutItem) {
  for (const set of item.sets) {
    if (!isWork(set)) continue
    const w = set.weight || 0, r = set.reps || 0
    best.weight = Math.max(best.weight, w); best.e1rm = Math.max(best.e1rm, epley(w, r))
    if (r > (best.repsAt.get(w) || 0)) best.repsAt.set(w, r)
  }
}
function compare(prior: Best, item: WorkoutItem, date: string): PersonalRecord | undefined {
  if (assisted(item.name) || timed(item) || !item.sets.some(isWork)) return
  if (!prior.weight && !prior.repsAt.size) return           // первое выполнение — не рекорд
  const work = item.sets.filter(isWork)
  let top: SetEntry | undefined
  for (const set of work)
    if ((set.weight || 0) > 0 && (!top || set.weight! > top.weight! || (set.weight === top.weight && (set.reps || 0) > (top.reps || 0)))) top = set
  const base = {exerciseId: item.exerciseId, name: item.name, date}
  if (top && top.weight! > prior.weight) return {...base, kind: 'weight', value: top.weight!, weight: top.weight, reps: top.reps}
  const strongest = Math.max(0, ...work.map(set => epley(set.weight || 0, set.reps || 0)))
  if (strongest > prior.e1rm + 0.01 && prior.e1rm > 0) {
    const set = work.find(s => epley(s.weight || 0, s.reps || 0) === strongest)!
    return {...base, kind: 'e1rm', value: Math.round(strongest * 10) / 10, weight: set.weight, reps: set.reps}
  }
  const more = work.find(set => (set.weight || 0) > 0 && (set.reps || 0) > (prior.repsAt.get(set.weight!) || Infinity))
  if (more) return {...base, kind: 'reps', value: more.reps!, weight: more.weight, reps: more.reps}
}

/**
 * Рекорды всех тренировок за один хронологический проход: id тренировки → её рекорды.
 * Результат совпадает с `recordsIn` для каждой тренировки, но не пересчитывает историю заново.
 */
export function recordIndex(workouts: Finished[]) {
  const out = new Map<string, PersonalRecord[]>()
  const state = new Map<string, Best>()
  const ordered = finishedOnly(workouts).reverse()
  for (let i = 0; i < ordered.length;) {
    let j = i
    while (j < ordered.length && ordered[j].date === ordered[i].date) j++
    const group = ordered.slice(i, j)
    for (const workout of group) {
      const records: PersonalRecord[] = []
      for (const item of workout.items) {
        let prior = state.get(item.exerciseId) || emptyBest()
        // Другие тренировки того же дня тоже считаются «прошлыми» — так устроен `bests`.
        const same = group.filter(other => other !== workout).flatMap(other => other.items.filter(x => x.exerciseId === item.exerciseId && x.sets.some(set => set.done)))
        if (same.length) {
          prior = {weight: prior.weight, e1rm: prior.e1rm, repsAt: new Map(prior.repsAt)}
          same.forEach(x => absorb(prior, x))
        }
        const record = compare(prior, item, workout.date)
        if (record) records.push(record)
      }
      if (records.length) out.set(workout.id, records)
    }
    for (const workout of group) for (const item of workout.items) {
      if (!item.sets.some(set => set.done)) continue
      let best = state.get(item.exerciseId)
      if (!best) state.set(item.exerciseId, best = emptyBest())
      absorb(best, item)
    }
    i = j
  }
  return out
}

/** Период экрана: число дней или 0 — вся история. */
export type Period = 0 | 7 | 30 | 90
export function periodRange(period: number, date: string) {
  if (!period) return {from: '0000-01-01', to: date, prevFrom: '', prevTo: ''}
  return {from: shiftDate(date, 1 - period), to: date, prevFrom: shiftDate(date, 1 - 2 * period), prevTo: shiftDate(date, -period)}
}

export type Metric = 'weight' | 'e1rm' | 'reps' | 'volume'
/** Значение метрики за одно выполнение упражнения (0 — нет данных). */
export function metricOf(item: WorkoutItem, metric: Metric) {
  const work = item.sets.filter(isWork)
  if (metric === 'weight') return Math.max(0, ...work.map(set => set.weight || 0))
  if (metric === 'e1rm') return Math.round(Math.max(0, ...work.map(set => epley(set.weight || 0, set.reps || 0))) * 10) / 10
  if (metric === 'reps') return Math.max(0, ...work.map(set => set.reps || 0))
  return assisted(item.name) ? 0 : work.reduce((n, set) => n + (set.weight || 0) * (set.reps || 0), 0)
}

/**
 * Точки графика упражнения от старых к новым. `mark` — значение превысило всё, что было раньше
 * (с учётом истории до начала периода); первое выполнение рекордом не считается.
 */
export function series(entries: Entry[], metric: Metric, from = '') {
  const points: {x: string; y: number; mark: boolean; id: string}[] = []
  let best = 0, seen = false
  for (let i = entries.length - 1; i >= 0; i--) {
    const {workout, item} = entries[i]
    const y = metricOf(item, metric)
    if (!(y > 0)) continue
    if (workout.date >= from) points.push({x: workout.date, y, mark: seen && y > best, id: workout.id})
    best = Math.max(best, y); seen = true
  }
  return points
}

export type TopExercise = {exerciseId: string; name: string; times: number; last: string; best?: SetEntry; reps: number}
/** Самые частые силовые упражнения периода с лучшим подходом. */
export function topExercises(index: Map<string, Entry[]>, from: string, to: string, limit = 8): TopExercise[] {
  const out: TopExercise[] = []
  for (const [exerciseId, entries] of index) {
    let times = 0, best: SetEntry | undefined, reps = 0, name = '', last = ''
    for (const {workout, item} of entries) {
      if (workout.date < from || workout.date > to || timed(item) || !item.sets.some(isWork)) continue
      times++; name ||= item.name; last ||= workout.date
      for (const set of item.sets) {
        if (!isWork(set)) continue
        reps = Math.max(reps, set.reps || 0)
        if ((set.weight || 0) > 0 && !assisted(item.name) && (!best || set.weight! > best.weight! || (set.weight === best.weight && (set.reps || 0) > (best.reps || 0)))) best = set
      }
    }
    if (times) out.push({exerciseId, name, times, last, best, reps})
  }
  return out.sort((a, b) => b.times - a.times || b.last.localeCompare(a.last) || a.name.localeCompare(b.name, 'ru')).slice(0, limit)
}

export type CardioRow = {exerciseId: string; name: string; sessions: number; seconds: number; distance: number
  /** Темп, минут на километр, и скорость, км/ч — только по подходам, где записана дистанция. */
  pace: number; speed: number; pulse: number}
/** Кардио и упражнения на время за период. */
export function cardioSummary(index: Map<string, Entry[]>, from: string, to: string): CardioRow[] {
  const out: CardioRow[] = []
  for (const [exerciseId, entries] of index) {
    let sessions = 0, seconds = 0, distance = 0, paced = 0, pulseSum = 0, pulseTime = 0, name = ''
    for (const {workout, item} of entries) {
      if (workout.date < from || workout.date > to || !timed(item)) continue
      const sets = item.sets.filter(set => isCounted(set) && (set.seconds || 0) > 0)
      if (!sets.length) continue
      sessions++; name ||= item.name
      for (const set of sets) {
        seconds += set.seconds!
        if ((set.distance || 0) > 0) { distance += set.distance!; paced += set.seconds! }
        if ((set.pulse || 0) > 0) { pulseSum += set.pulse! * set.seconds!; pulseTime += set.seconds! }
      }
    }
    if (sessions) out.push({exerciseId, name, sessions, seconds, distance,
      pace: distance ? paced / 60 / distance : 0, speed: paced ? distance / (paced / 3600) : 0,
      pulse: pulseTime ? Math.round(pulseSum / pulseTime) : 0})
  }
  return out.sort((a, b) => b.seconds - a.seconds)
}

export type BodyRow = {exerciseId: string; name: string; sessions: number; sets: number; reps: number; best: number}
/** Упражнения с собственным весом за период: считаются повторы, а не килограммы. */
export function bodyweightSummary(index: Map<string, Entry[]>, from: string, to: string): BodyRow[] {
  const out: BodyRow[] = []
  for (const [exerciseId, entries] of index) {
    let sessions = 0, sets = 0, reps = 0, best = 0, name = ''
    for (const {workout, item} of entries) {
      if (workout.date < from || workout.date > to || timed(item)) continue
      const own = modeOf(item) === 'body'
      const rows = item.sets.filter(set => isCounted(set) && (set.reps || 0) > 0 && (own || !(set.weight || 0)))
      if (!rows.length) continue
      sessions++; name ||= item.name; sets += rows.length
      for (const set of rows) { reps += set.reps!; best = Math.max(best, set.reps!) }
    }
    if (sessions) out.push({exerciseId, name, sessions, sets, reps, best})
  }
  return out.sort((a, b) => b.reps - a.reps)
}

export type HeatDay = {date: string; sets: number; level: 0 | 1 | 2 | 3; future: boolean}
/** Тепловая карта: недели столбцами с понедельника; уровень — по числу выполненных подходов за день. */
export function heatmap(workouts: Finished[], weeks: number, end: string): HeatDay[] {
  const start = shiftDate(weekStart(end), -(weeks - 1) * 7)
  const sets = new Map<string, number>()
  for (const workout of workouts) {
    if (!workout.finished || workout.trashedAt || workout.date < start) continue
    sets.set(workout.date, (sets.get(workout.date) || 0) + Math.max(1, workout.items.reduce((n, item) => n + item.sets.filter(set => set.done).length, 0)))
  }
  return Array.from({length: weeks * 7}, (_, i) => {
    const date = shiftDate(start, i), n = sets.get(date) || 0
    return {date, sets: n, level: !n ? 0 : n < 10 ? 1 : n < 20 ? 2 : 3, future: date > end}
  })
}
