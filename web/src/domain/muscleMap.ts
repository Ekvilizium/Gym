// Карта нагрузки по группам мышц: факт, косвенная нагрузка, давность, план программы, изменение к прошлому периоду.
import {classify, muscleInfo} from './exerciseCatalog'
import {finishedOnly, isWork, MUSCLES, type Finished} from './metrics'
import {shiftDate, type Plan} from './types'

export type MapMode = 'fact' | 'indirect' | 'recency' | 'plan' | 'growth'
export type MuscleRow = {
  name: string
  /** Рабочие подходы упражнений, где группа основная. */
  direct: number
  /** Половина подхода за каждое упражнение, где группа вспомогательная. */
  indirect: number
  /** Прямые подходы за предыдущий такой же период. */
  previous: number
  /** Дата последней прямой нагрузки за всю историю (не только за период). */
  last?: string
  /** Дней с последней прямой нагрузки; null — записей нет. */
  days: number | null
  /** Подходов за один проход активной программы. */
  planned: number
  exercises: {name: string; sets: number}[]
}

/** Подходы по группам за один проход программы (для недельной программы — за неделю). */
export function plannedSets(plan: Pick<Plan, 'days'> | undefined) {
  const out = new Map<string, number>()
  for (const day of plan?.days || [])
    for (const item of day.items) {
      const group = classify(item.name)
      out.set(group, (out.get(group) || 0) + (item.sets || 0))
    }
  return out
}

/** Изменение к предыдущему периоду: разница и процент (null, если сравнивать не с чем). */
export function growth(now: number, before: number) {
  return {diff: now - before, percent: before > 0 ? Math.round(((now - before) / before) * 100) : null}
}

/** Ориентировочная часть группы по названию упражнения — только для плеч и ног. */
export function subArea(name: string, group: string) {
  const n = name.toLowerCase().replaceAll('ё', 'е')
  if (group === 'Плечи')
    return /задн|обратн|в наклоне|rear|reverse/.test(n) ? 'Задняя дельта'
      : /сторон|махи|разведен|lateral/.test(n) ? 'Средняя дельта'
      : /жим|перед|front|press/.test(n) ? 'Передняя дельта' : 'Без уточнения'
  if (group === 'Ноги')
    return /сгибание ног|румын|мертв|leg curl|hamstring/.test(n) ? 'Задняя поверхность бедра'
      : /присед|разгибание ног|жим ног|выпад|squat|lunge|leg press|leg extension/.test(n) ? 'Квадрицепсы' : 'Без уточнения'
  return group
}
export const hasSubAreas = (group: string) => group === 'Плечи' || group === 'Ноги'

/** Подходы группы по её частям, от большего к меньшему. */
export function breakdown(exercises: {name: string; sets: number}[], group: string) {
  const bucket = new Map<string, number>()
  for (const exercise of exercises) {
    const part = subArea(exercise.name, group)
    bucket.set(part, (bucket.get(part) || 0) + exercise.sets)
  }
  return [...bucket.entries()].map(([name, sets]) => ({name, sets})).sort((a, b) => b.sets - a.sets)
}

/**
 * Строки карты за `period` дней, заканчивающихся датой `date` (включительно).
 * Возвращает все группы из MUSCLES; «Другие» добавляется, только если на неё пришлись подходы.
 */
export function muscleRows(workouts: Finished[], date: string, period: number, plan?: Pick<Plan, 'days'>): MuscleRow[] {
  const from = shiftDate(date, 1 - period), prevFrom = shiftDate(date, 1 - period * 2)
  const planned = plannedSets(plan)
  const rows = new Map<string, MuscleRow & {byName: Map<string, number>}>()
  const row = (name: string) => {
    let found = rows.get(name)
    if (!found) rows.set(name, found = {name, direct: 0, indirect: 0, previous: 0, days: null, planned: planned.get(name) || 0, exercises: [], byName: new Map()})
    return found
  }
  for (const name of MUSCLES) row(name)
  for (const workout of finishedOnly(workouts)) {
    if (workout.date > date) continue
    for (const item of workout.items) {
      const count = item.sets.filter(isWork).length
      if (!count) continue
      const info = muscleInfo(item.name)
      const main = row(info.primary)
      if (!main.last || workout.date > main.last) main.last = workout.date
      if (workout.date >= from) {
        main.direct += count
        main.byName.set(item.name, (main.byName.get(item.name) || 0) + count)
        for (const muscle of info.secondary) if (muscle !== info.primary) row(muscle).indirect += count / 2
      } else if (workout.date >= prevFrom) main.previous += count
    }
  }
  return [...rows.values()]
    .filter(r => (MUSCLES as readonly string[]).includes(r.name) || r.direct > 0)
    .map(({byName, ...r}) => ({
      ...r,
      days: r.last ? Math.round((Date.parse(date) - Date.parse(r.last)) / 86400000) : null,
      exercises: [...byName.entries()].map(([name, sets]) => ({name, sets})).sort((a, b) => b.sets - a.sets),
    }))
}

/** Неотрицательная величина для полосы и яркости на модели в выбранном режиме. */
export function modeValue(row: MuscleRow, mode: MapMode, period: number) {
  switch (mode) {
    case 'fact': return row.direct
    case 'indirect': return row.direct + row.indirect
    // Чем свежее нагрузка, тем больше значение; горизонт — период, но не меньше двух недель.
    case 'recency': return row.days == null ? 0 : Math.max(0, Math.max(period, 14) - row.days)
    case 'plan': return row.planned
    case 'growth': return Math.max(0, row.direct - row.previous)
  }
}

/** Сортировка для списка: по величине режима, затем по прямым подходам; порядок групп при равенстве сохраняется. */
export function sortRows(rows: MuscleRow[], mode: MapMode, period: number) {
  return [...rows].sort((a, b) => modeValue(b, mode, period) - modeValue(a, mode, period) || b.direct - a.direct)
}
