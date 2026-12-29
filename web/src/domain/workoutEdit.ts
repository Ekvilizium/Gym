// Правки тренировки в журнале: суперсеты, порядок, повтор тренировки, сравнение с прошлой, сетка календаря.
import {finishedOnly, type Finished} from './metrics'
import {uid, type WorkoutItem} from './types'

const LETTERS = 'АБВГДЕЖЗ'
export type SupersetLabel = {group: number; letter: string; size: number}

/** Метки суперсетов: номер связки по порядку и буква упражнения внутри неё (А, Б…). Одиночные связки не считаются. */
export function supersetLabels(items: Pick<WorkoutItem, 'superset'>[]): (SupersetLabel | undefined)[] {
  const groups = new Map<string, number[]>()
  items.forEach((item, i) => { if (item.superset) groups.set(item.superset, [...(groups.get(item.superset) || []), i]) })
  const out: (SupersetLabel | undefined)[] = items.map(() => undefined)
  let group = 0
  for (const members of groups.values()) {
    if (members.length < 2) continue
    group++
    members.forEach((index, n) => { out[index] = {group, letter: LETTERS[n] || String(n + 1), size: members.length} })
  }
  return out
}

/** Объединяет упражнение со следующим в суперсет (или присоединяет к уже существующему). Меняет массив. */
export function linkNext(items: WorkoutItem[], index: number) {
  const a = items[index], b = items[index + 1]
  if (!a || !b) return false
  const id = a.superset || b.superset || uid()
  const merged = b.superset && b.superset !== id ? b.superset : undefined
  for (const item of items) if (merged && item.superset === merged) item.superset = id
  a.superset = id; b.superset = id
  return true
}

/** Убирает упражнение из суперсета; оставшееся в одиночестве упражнение тоже освобождается. Меняет массив. */
export function unlink(items: WorkoutItem[], index: number) {
  const id = items[index]?.superset
  if (!id) return false
  delete items[index].superset
  const rest = items.filter(item => item.superset === id)
  if (rest.length === 1) delete rest[0].superset
  return true
}

/** Сдвигает упражнение на одну позицию. Меняет массив. */
export function moveItem<T>(items: T[], index: number, delta: -1 | 1) {
  const to = index + delta
  if (index < 0 || index >= items.length || to < 0 || to >= items.length) return false
  ;[items[index], items[to]] = [items[to], items[index]]
  return true
}

/** Предыдущая завершённая тренировка того же дня программы (для свободных — с тем же названием). */
export function previousSame(workouts: Finished[], workout: Finished): Finished | undefined {
  const same = (w: Finished) => workout.dayId ? w.planId === workout.planId && w.dayId === workout.dayId : !w.dayId && w.name === workout.name
  return finishedOnly(workouts).find(w => w.id !== workout.id && same(w) &&
    (w.date < workout.date || (w.date === workout.date && (w.endedAt || 0) < (workout.endedAt ?? Infinity))))
}

/** Те же упражнения с пустыми подходами — для «Повторить тренировку». Типы подходов и заметки сохраняются. */
export function repeatItems(items: WorkoutItem[]): WorkoutItem[] {
  return items.filter(item => !item.skipped && item.sets.length).map(item => ({
    ...item, id: uid(),
    sets: item.sets.map(set => ({done: false, ...(set.kind && set.kind !== 'work' ? {kind: set.kind} : {})})),
  }))
}

/**
 * Возобновление завершённой тренировки. Начало сдвигается так, чтобы уже набранная длительность сохранилась:
 * иначе после повторного завершения время считалось бы от исходного старта — часы и дни вместо минут. Меняет объект.
 */
export function resume(workout: {finished?: boolean; startedAt?: number; endedAt?: number}, now: number) {
  if (workout.startedAt && workout.endedAt) workout.startedAt = now - Math.max(0, workout.endedAt - workout.startedAt)
  workout.finished = false
  delete workout.endedAt
}

/** Сетка месяца «YYYY-MM» с понедельника: пустые ячейки — null. */
export function monthGrid(month: string): (string | null)[] {
  const first = new Date(month + '-01T00:00:00Z')
  const lead = (first.getUTCDay() + 6) % 7
  const days = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate()
  return [...Array.from({length: lead}, () => null), ...Array.from({length: days}, (_, i) => `${month}-${String(i + 1).padStart(2, '0')}`)]
}
export function shiftMonth(month: string, delta: number) {
  const date = new Date(month + '-01T00:00:00Z')
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + delta, 1)).toISOString().slice(0, 7)
}
