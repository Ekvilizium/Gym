// Правки программы в редакторе: порядок, суперсеты, копии. Чистые функции — исходные данные не меняются.
import {timed} from './exerciseMode'
import {uid, type Plan, type PlanDay, type PlanItem, type Prescription} from './types'

export function move<T>(list: T[], from: number, to: number): T[] {
  const target = Math.max(0, Math.min(list.length - 1, to))
  if (from === target || !list[from]) return list
  const next = [...list]
  next.splice(target, 0, ...next.splice(from, 1))
  return next
}

const without = (item: PlanItem): PlanItem => { const {superset: _superset, ...rest} = item; return rest }

/**
 * Суперсет — подряд идущие упражнения с общим `superset`. После перестановок и удалений
 * одиночки теряют метку, а разорванные группы получают разные идентификаторы.
 */
export function tidySupersets(items: PlanItem[], id: () => string = uid): PlanItem[] {
  const seen = new Set<string>()
  const out: PlanItem[] = []
  for (let i = 0; i < items.length;) {
    const key = items[i].superset
    let end = i + 1
    while (key && items[end]?.superset === key) end++
    const run = items.slice(i, end)
    if (!key) out.push(...run)
    else if (run.length < 2) out.push(...run.map(without))
    else if (seen.has(key)) { const fresh = id(); out.push(...run.map(item => ({...item, superset: fresh}))) }
    else { seen.add(key); out.push(...run) }
    i = end
  }
  return out.some((item, i) => item !== items[i]) ? out : items
}

/** Связано ли упражнение со следующим в один суперсет. */
export const linkedToNext = (items: PlanItem[], index: number) =>
  !!items[index]?.superset && items[index].superset === items[index + 1]?.superset

/** Связывает упражнение со следующим в суперсет или разрывает эту связь. */
export function toggleLink(items: PlanItem[], index: number, id: () => string = uid): PlanItem[] {
  if (!items[index] || !items[index + 1]) return items
  const next = [...items]
  if (linkedToNext(items, index)) {
    const key = items[index].superset, fresh = id()
    for (let i = index + 1; i < next.length && next[i].superset === key; i++) next[i] = {...next[i], superset: fresh}
  } else {
    const key = items[index].superset || id(), tail = items[index + 1].superset
    next[index] = {...next[index], superset: key}
    next[index + 1] = {...next[index + 1], superset: key}
    for (let i = index + 2; tail && i < next.length && next[i].superset === tail; i++) next[i] = {...next[i], superset: key}
  }
  return tidySupersets(next, id)
}

/** Копия программы со свежими идентификаторами дней, упражнений и суперсетов. */
export function copyPlan(plan: Plan, name = plan.name): Plan {
  return {
    name,
    days: plan.days.map((day): PlanDay => {
      const groups = new Map<string, string>()
      return {...day, id: uid(), items: day.items.map(item => {
        const copy: PlanItem = {...item, id: uid()}
        if (item.superset) copy.superset = groups.get(item.superset) || groups.set(item.superset, uid()).get(item.superset)!
        return copy
      })}
    }),
  }
}

const LIMITS: Record<Exclude<keyof Prescription, 'required' | 'alternate' | 'strategy'>, [max: number, whole: boolean]> = {
  priority: [5, true], rest: [900, true], target: [1000, false], reserve: [10, true], step: [100, false], warmups: [10, true],
}
/** Приводит значение настройки нагрузки к допустимому диапазону; пустое — «не задано». */
export function clampSetting(key: keyof typeof LIMITS, value: number | undefined) {
  if (value == null || !Number.isFinite(value)) return undefined
  const [max, whole] = LIMITS[key]
  return Math.min(max, Math.max(0, whole ? Math.round(value) : value))
}
export const clampSets = (value: number | undefined) => Math.min(30, Math.max(1, Math.round(value || 1)))

/** Программа в виде, пригодном для сохранения: без пустых названий, незаданных полей и лишних целей. */
export function cleanPlan(plan: Plan): Plan {
  return {
    ...plan,
    name: plan.name.trim().replace(/\s+/g, ' ').slice(0, 80) || 'Моя программа',
    days: plan.days.map((day, index): PlanDay => {
      const focus = day.focus?.trim().slice(0, 80)
      const items = tidySupersets(day.items.map(item => {
        const next = {...item, sets: clampSets(item.sets), reps: item.reps.trim().slice(0, 20) || '8–12'} as PlanItem & Record<string, unknown>
        if (timed(next)) next.seconds = Math.min(36000, Math.max(1, Math.round(item.seconds || 30)))
        else delete next.seconds
        if (!next.alternate?.trim()) delete next.alternate
        if (!next.required) delete next.required
        for (const key of Object.keys(next)) if (next[key] === undefined || next[key] === null) delete next[key]
        return next as PlanItem
      }))
      return {
        id: day.id, name: day.name.trim().slice(0, 60) || `День ${index + 1}`,
        ...(focus ? {focus} : {}), ...(day.weekday != null && day.weekday >= 0 ? {weekday: day.weekday} : {}), items,
      }
    }),
  }
}

/** Отличается ли содержимое программы (название и дни) — основа для защиты несохранённых правок. */
export const samePlan = (a: Plan, b: Plan) => a.name === b.name && JSON.stringify(a.days) === JSON.stringify(b.days)

/** Короткая сводка настроек упражнения для строки редактора. */
export function describeLoad(item: PlanItem): string[] {
  return [
    item.priority ? `приоритет ${item.priority}` : '',
    item.rest != null ? `отдых ${item.rest} с` : '',
    item.target ? `цель ${String(item.target).replace('.', ',')} кг` : '',
    item.warmups ? `разминка ${item.warmups}` : '',
    item.reserve ? `запас ${item.reserve}` : '',
    item.strategy === 'reps' ? 'только повторы' : item.strategy === 'manual' ? 'вручную' : '',
    item.required ? 'обязательное' : '',
  ].filter(Boolean)
}
