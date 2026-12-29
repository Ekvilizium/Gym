// «Что проверить»: простые эвристики по дневнику. Это подсказки, а не тренерские или медицинские выводы.
import {timed} from './exerciseMode'
import {historyIndex, type Entry} from './analytics'
import {assisted, finishedOnly, isWork, trend, volume, weekStart, type Finished} from './metrics'
import {advice} from './planning'
import {shiftDate, type Gym, type Plan, type PlanItem, type Prefs, type SetEntry} from './types'

export const clampGoal = (goal: number | undefined) => Math.max(1, Math.min(14, Math.round(goal || 3)))

/** Цель недели: сколько тренировок сделано с понедельника. */
export function weekGoal(workouts: Finished[], date: string, goal?: number) {
  const from = weekStart(date), target = clampGoal(goal)
  const done = workouts.filter(w => w.finished && !w.trashedAt && w.date >= from && w.date <= date).length
  return {done, goal: target, left: Math.max(0, target - done), daysLeft: 6 - Math.round((Date.parse(date) - Date.parse(from)) / 86400000)}
}

/** Тоннаж за последние 7 дней против предыдущих 7. `change` — проценты, null — сравнивать не с чем. */
export function tonnageChange(workouts: Finished[], date: string) {
  let now = 0, before = 0, count = 0, countBefore = 0
  const from = shiftDate(date, -6), prevFrom = shiftDate(date, -13)
  for (const w of workouts) {
    if (!w.finished || w.trashedAt || w.date > date || w.date < prevFrom) continue
    if (w.date >= from) { now += volume(w); count++ } else { before += volume(w); countBefore++ }
  }
  return {now, before, count, countBefore, change: before > 0 ? Math.round((now / before - 1) * 1000) / 10 : null}
}

export type InsightKind = 'stale' | 'skipped' | 'down' | 'increase' | 'plateau'
export type Insight = {
  kind: InsightKind; exerciseId: string; name: string
  /** Дата последнего выполнения (нет — упражнение программы ещё ни разу не записано). */
  last?: string
  /** increase: предлагаемый вес; plateau: вес, на котором результат не меняется. */
  weight?: number
  reps?: number
  /** down: изменение расчётного максимума, %. */
  change?: number
  /** skipped: пропущено `missed` из `of` последних тренировок дня. */
  missed?: number
  of?: number
}
const ORDER: InsightKind[] = ['increase', 'down', 'plateau', 'skipped', 'stale']

const topSet = (sets: SetEntry[]) => {
  let best: SetEntry | undefined
  for (const set of sets)
    if (isWork(set) && (set.weight || 0) > 0 && (!best || set.weight! > best.weight! || (set.weight === best.weight && (set.reps || 0) > (best.reps || 0)))) best = set
  return best
}

/** Плато: лучший подход (вес и повторы) одинаков в четырёх последних выполнениях. */
export function plateau(entries: Entry[]) {
  const tops = entries.map(e => topSet(e.item.sets)).filter((s): s is SetEntry => !!s).slice(0, 4)
  if (tops.length < 4) return null
  return tops.every(s => s.weight === tops[0].weight && (s.reps || 0) === (tops[0].reps || 0)) ? {weight: tops[0].weight!, reps: tops[0].reps || 0} : null
}

/**
 * Подсказки по упражнениям: по одной на упражнение. Проверяются упражнения активной программы
 * и те, что выполнялись не меньше трёх раз за 90 дней.
 */
export function exerciseInsights(workouts: Finished[], options: {
  date: string; plan?: Plan & {id: string}; training?: Prefs['training']; gym: Gym; staleDays?: number
}): Insight[] {
  const {date, plan, training, gym, staleDays = 21} = options
  const finished = finishedOnly(workouts).filter(w => w.date <= date)
  const index = historyIndex(finished)
  const candidates = new Map<string, {name: string; config?: PlanItem; days: string[]}>()
  for (const day of plan?.days || []) for (const item of day.items) {
    const known = candidates.get(item.exerciseId)
    if (known) known.days.push(day.id); else candidates.set(item.exerciseId, {name: item.name, config: item, days: [day.id]})
  }
  const recentFrom = shiftDate(date, -90)
  for (const [id, entries] of index)
    if (!candidates.has(id) && entries.filter(e => e.workout.date >= recentFrom).length >= 3) candidates.set(id, {name: entries[0].item.name, days: []})

  const out: Insight[] = []
  const staleBefore = shiftDate(date, -staleDays)
  for (const [exerciseId, {name, config, days}] of candidates) {
    const entries = index.get(exerciseId) || []
    const last = entries[0]
    const base = {exerciseId, name: last?.item.name || name, last: last?.workout.date}
    if (!last) {
      // Упражнение программы без единой записи имеет смысл показывать, только когда дневник уже ведётся.
      if (finished.length >= 3) out.push({...base, kind: 'stale'})
      continue
    }
    if (last.workout.date < staleBefore) { out.push({...base, kind: 'stale'}); continue }

    const first = entries[entries.length - 1].workout.date
    let skipped: Insight | undefined
    for (const dayId of days) {
      const sessions = finished.filter(w => w.planId === plan!.id && w.dayId === dayId && w.date >= first).slice(0, 4)
      const missed = sessions.filter(w => !w.items.some(x => x.exerciseId === exerciseId && x.sets.some(set => set.done))).length
      if (sessions.length >= 3 && missed >= 2) skipped = {...base, kind: 'skipped', missed, of: sessions.length}
    }

    const strength = !timed(last.item) && !assisted(last.item.name)
    const next = strength ? advice(last.item, training, gym, config || last.item) : null
    if (next?.increase) { out.push({...base, kind: 'increase', weight: next.weight}); continue }
    if (strength) {
      const seen = new Set<string>()
      const subset = entries.slice(0, 12).map(e => e.workout).filter(w => !seen.has(w.id) && !!seen.add(w.id))
      const t = trend(subset, exerciseId)
      if (t.status === 'down') { out.push({...base, kind: 'down', change: t.change ?? undefined}); continue }
      const flat = plateau(entries)
      if (flat) { out.push({...base, kind: 'plateau', ...flat}); continue }
    }
    if (skipped) out.push(skipped)
  }
  return out.sort((a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind) || (a.last || '').localeCompare(b.last || '') || a.name.localeCompare(b.name, 'ru'))
}

export type Missed = {date: string; plan: string; day: string}
/** Записи календаря за последние `days` дней (не считая сегодня), по которым нет завершённой тренировки в тот же день. */
export function missedPlanned(workouts: Finished[], planned: Prefs['calendar']['planned'], date: string, days = 30): Missed[] {
  const from = shiftDate(date, -days), out: Missed[] = []
  for (const [day, entries] of Object.entries(planned || {})) {
    if (day >= date || day < from) continue
    for (const entry of entries || [])
      if (!workouts.some(w => w.finished && !w.trashedAt && w.date === day && w.planId === entry.plan && (!w.dayId || w.dayId === entry.day)))
        out.push({date: day, plan: entry.plan, day: entry.day})
  }
  return out.sort((a, b) => b.date.localeCompare(a.date))
}

/**
 * Средний тоннаж тренировки по самооценке энергии в тот же день (1–5).
 * Только когда оценённых тренировочных дней не меньше `min`: иначе сравнение ни о чём не говорит.
 */
export function energyTonnage(workouts: Finished[], energy: Map<string, number>, min = 5) {
  const groups = new Map<number, {count: number; total: number}>()
  const days = new Set<string>()
  for (const w of workouts) {
    if (!w.finished || w.trashedAt) continue
    const level = energy.get(w.date)
    if (!level || level < 1 || level > 5) continue
    const tonnage = volume(w)
    if (!(tonnage > 0)) continue
    days.add(w.date)
    const group = groups.get(level) || {count: 0, total: 0}
    group.count++; group.total += tonnage
    groups.set(level, group)
  }
  if (days.size < min) return null
  return {days: days.size, rows: [...groups.entries()].sort((a, b) => a[0] - b[0]).map(([level, g]) => ({level, count: g.count, average: Math.round(g.total / g.count)}))}
}
