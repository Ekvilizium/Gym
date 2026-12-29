// Планирование: какой день тренировать, как собрать тренировку из программы, чем заменить упражнение.
import {classify, muscleInfo} from './exerciseCatalog'
import {identity, lookup} from './exerciseDatabase'
import {defaults, timed} from './exerciseMode'
import {assisted, isWork, suggest, type Finished} from './metrics'
import {shiftDate, uid, type Gym, type Plan, type PlanDay, type PlanItem, type Prefs, type Prescription, type SetEntry, type Workout, type WorkoutItem} from './types'

export const WEEKDAYS = ['Воскресенье', 'Понедельник', 'Вторник', 'Среда', 'Четверг', 'Пятница', 'Суббота']
export const WEEKDAYS_SHORT = ['вс', 'пн', 'вт', 'ср', 'чт', 'пт', 'сб']

export const baseGym = (): Gym => ({
  name: 'Основной зал', bar: 20, plates: [25, 20, 15, 10, 5, 2.5, 1.25],
  equipment: [], excluded: '', step: 1, max: 50, machines: {},
})
export const currentGym = (gyms: Prefs['gyms'] | undefined) => gyms?.list?.[gyms.current || 0] || baseGym()

/** День недели дня программы: явный, иначе по названию («Вторник…»), иначе −1. */
export const weekdayOf = (day: {name: string; weekday?: number}) =>
  day.weekday ?? WEEKDAYS.findIndex(name => day.name.toLowerCase().startsWith(name.toLowerCase()))

const isDumbbell = (name: string) => lookup(name)?.equipment === 'dumbbell' || /гантел|молотк/i.test(name)

export function stepFor(item: {name: string; exerciseId?: string} & Prescription, training: Prefs['training'] | undefined, gym: Gym) {
  return training?.steps?.[item.exerciseId || identity(item.name)] || item.step || (isDumbbell(item.name) ? gym.step : 2.5)
}

/** Совет по весу на основе прошлого выполнения упражнения. */
export function advice(last: WorkoutItem, training: Prefs['training'] | undefined, gym: Gym, config: Prescription = last) {
  if (training?.auto === false || config.strategy === 'manual' || timed(last) || assisted(last.name)) return null
  const next = suggest(last, stepFor({...last, ...config}, training, gym))
  if (!next) return null
  const reserveOk = last.sets.filter(isWork).every(set => !config.reserve || (set.rir != null && set.rir >= config.reserve))
  const increase = next.increase && config.strategy !== 'reps' && reserveOk && (!isDumbbell(last.name) || next.weight <= gym.max)
  return increase ? next : {increase: false, weight: last.sets.find(isWork)?.weight ?? next.weight}
}

type Context = {training?: Prefs['training']; calendar?: Prefs['calendar']}

/** Какой день программы предложить на дату. */
export function chooseDay(plan: Plan & {id: string}, date: string, workouts: Finished[], context: Context = {}): PlanDay | undefined {
  const days = plan.days
  if (!days.length) return undefined
  const history = workouts
    .filter(w => w.finished && !w.trashedAt && w.planId === plan.id && w.date <= date)
    .sort((a, b) => b.date.localeCompare(a.date) || (b.endedAt || 0) - (a.endedAt || 0))
  const completed = (dayId: string, from: string) => history.some(w => w.dayId === dayId && w.date >= from)
  const planned = context.calendar?.planned?.[date]?.find(entry => entry.plan === plan.id && !completed(entry.day, date))
  if (planned) {
    const day = days.find(d => d.id === planned.day)
    if (day) return day
  }
  const last = history[0]
  const cycle = days[(days.findIndex(d => d.id === last?.dayId) + 1) % days.length]
  const mode = context.training?.mode
  if (mode === 'cycle') return cycle
  const weekday = new Date(date + 'T00:00:00Z').getUTCDay()
  const scheduled = days.find(d => weekdayOf(d) === weekday && !completed(d.id, date))
  // Программу только что выбрали и ещё ни разу не выполняли: первый день предлагается сразу, а не «день отдыха»
  // до ближайшего дня по расписанию. В строгом режиме расписание соблюдается буквально.
  if (!history.length && !scheduled && mode !== 'fixed') return days[0]
  if (mode !== 'adaptive') return scheduled || (!days.some(d => weekdayOf(d) >= 0) ? cycle : undefined)
  const missed = days.filter(d => weekdayOf(d) >= 0 && weekdayOf(d) !== weekday &&
    !completed(d.id, shiftDate(date, -((weekday - weekdayOf(d) + 7) % 7))))
  return missed.find(d => d.id === cycle?.id) || scheduled || missed[0] || cycle
}

/** Текущая неделя цикла нагрузки: строки вида «Объём 100%», зацикленные от даты начала. */
export function phase(training: Prefs['training'] | undefined, date: string) {
  const weeks = training?.cycle?.split('\n').filter(line => line.trim()) || []
  const index = Math.floor((Date.parse(date) - Date.parse(training?.start || '')) / 604800000)
  return index >= 0 && weeks.length ? weeks[index % weeks.length] : ''
}

/** Оценка длительности упражнения, секунды. */
export function estimate(item: PlanItem, rest = 90) {
  return (item.sets + (item.warmups || 0)) * ((timed(item) ? item.seconds || 30 : 40) + (item.rest ?? rest)) + 45
}
export const estimateMinutes = (items: PlanItem[], rest = 90) =>
  Math.round(items.reduce((n, item) => n + estimate(item, rest), 0) / 60)

/** Сокращает тренировку до лимита минут: обязательные остаются, дальше — по приоритету, суперсеты целиком. */
export function shorten<T extends PlanItem>(list: T[], limit: number, rest = 90): T[] {
  if (!limit) return list
  let budget = limit * 60
  const selected = new Set<T>()
  const ordered = [...list].sort((a, b) => Number(!!b.required) - Number(!!a.required) || (b.priority || 0) - (a.priority || 0))
  for (const item of ordered) {
    if (selected.has(item)) continue
    const group = item.superset ? list.filter(x => x.superset === item.superset) : [item]
    const time = group.reduce((n, x) => n + estimate(x, rest), 0)
    if (group.some(x => x.required) || time <= budget || !selected.size) {
      group.forEach(x => selected.add(x))
      budget -= time
    }
  }
  return list.filter(x => selected.has(x))
}

/** Превращает упражнения программы в упражнения тренировки с пустыми подходами. */
export function prepare(list: PlanItem[], week = ''): WorkoutItem[] {
  const percent = Number(week.match(/(\d+)%/)?.[1] || 100)
  return list.map(item => {
    const warm = timed(item) ? 0 : Math.min(10, item.warmups || 0)
    const count = Math.max(1, Math.min(30 - warm, Math.round(((item.sets || 1) * Math.max(10, Math.min(150, percent))) / 100)))
    const {sets: _sets, ...rest} = item
    return {
      ...rest,
      exerciseId: item.exerciseId || identity(item.name),
      sets: Array.from({length: count + warm}, (_, i): SetEntry => ({done: false, ...(i < warm ? {kind: 'warmup' as const} : {})})),
    }
  })
}

export function newItem(name: string, sets?: number, reps?: string): PlanItem {
  const base = defaults(name)
  return {id: uid(), exerciseId: identity(name), name: lookup(name)?.name || name, mode: base.mode,
    sets: sets ?? base.sets, reps: reps || base.reps, ...(timed(base) ? {seconds: base.seconds} : {})}
}

/** Замена упражнения в идущей тренировке: выполненные подходы остаются под прежним названием. */
export function replaceItem(items: WorkoutItem[], index: number, name: string, sets?: number, reps?: string) {
  const previous = items[index]
  const done = previous.sets.filter(set => set.done)
  const replacement: PlanItem = {
    ...newItem(name, Math.max(1, (sets ?? previous.sets.length) - done.length), reps || previous.reps),
    rest: previous.rest, superset: previous.superset,
  }
  const fresh = prepare([replacement])
  if (done.length) items.splice(index, 1, {...previous, sets: done, superset: undefined}, ...fresh)
  else items.splice(index, 1, ...fresh)
  return items
}

/** До четырёх замен: та же группа мышц, доступное в зале оборудование, без исключённых слов. */
export function alternatives(item: {name: string; alternate?: string}, candidates: string[], gym: Gym, history: Workout[]) {
  const omit = gym.excluded.toLowerCase().split(',').map(s => s.trim()).filter(Boolean)
  const group = classify(item.name), secondary = muscleInfo(item.name).secondary
  const pattern = (name: string) => name.toLowerCase().match(/жим|тяга|сгибан|разгибан|присед|press|row|curl|squat/)?.[0]
  const used = new Set(history.flatMap(w => w.items.map(x => x.name)))
  const own = identity(item.name)
  return [...new Set([item.alternate, ...candidates])]
    .filter((name): name is string => !!name && identity(name) !== own &&
      !omit.some(word => name.toLowerCase().includes(word)) &&
      (!gym.equipment.length || gym.equipment.includes(lookup(name)?.equipment || 'other')) &&
      (name === item.alternate || classify(name) === group))
    .map(name => ({
      name,
      score: Number(name === item.alternate) * 20 + Number(used.has(name)) * 2 +
        Number(!!pattern(name) && pattern(name) === pattern(item.name)) * 4 +
        Number(/наклон|incline/i.test(name) === /наклон|incline/i.test(item.name)) +
        muscleInfo(name).secondary.filter(m => secondary.includes(m)).length,
    }))
    .sort((a, b) => b.score - a.score).slice(0, 4)
}

/** Раскладка блинов на одну сторону грифа. Возвращает диски и нераспределённый остаток. */
export function plateLoad(total: number, bar: number, available: number[]) {
  let side = (total - bar) / 2
  const plates: number[] = []
  if (!(side > 0)) return {plates, rest: Math.max(0, total - bar), possible: total === bar}
  for (const plate of [...available].sort((a, b) => b - a))
    while (side >= plate - 1e-9) { plates.push(plate); side = Math.round((side - plate) * 1000) / 1000 }
  return {plates, rest: Math.round(side * 2 * 1000) / 1000, possible: side < 1e-9}
}

/** Порядок выполнения с учётом суперсетов: А1, Б1, А2, Б2… Возвращает [индекс упражнения, индекс подхода]. */
export function sequence(items: WorkoutItem[]): [number, number][] {
  const order: [number, number][] = []
  const seen = new Set<number>()
  items.forEach((item, i) => {
    if (seen.has(i) || item.skipped) return
    const group = item.superset ? items.map((x, j) => [x, j] as const).filter(([x]) => x.superset === item.superset && !x.skipped).map(([, j]) => j) : [i]
    group.forEach(j => seen.add(j))
    const rounds = Math.max(...group.map(j => items[j].sets.length))
    for (let round = 0; round < rounds; round++)
      for (const j of group) if (round < items[j].sets.length) order.push([j, round])
  })
  return order
}
export function nextStep(items: WorkoutItem[], from?: [number, number]): [number, number] | undefined {
  const order = sequence(items)
  const open = (step: [number, number]) => !items[step[0]].sets[step[1]].done
  if (from) {
    const at = order.findIndex(([i, s]) => i === from[0] && s === from[1])
    const later = order.slice(at + 1).find(open)
    if (later) return later
  }
  return order.find(open)
}
