// Операции над дневником. Интерфейс вызывает только их — правила предметной области в одном месте.
import {resume} from '../domain/workoutEdit'
import {identity} from '../domain/exerciseDatabase'
import {timed} from '../domain/exerciseMode'
import {exerciseHistory, type Finished} from '../domain/metrics'
import {currentGym, newItem, phase, prepare, replaceItem, shorten} from '../domain/planning'
import {today, uid, type Plan, type PlanDay, type PlanItem, type Prefs, type SetEntry, type Workout, type WorkoutItem} from '../domain/types'
import type {Store} from './store'

export const workoutsOf = (store: Store): Finished[] => store.list('workout').map(({id, data}) => ({...data, id}))
const pref = <K extends keyof Prefs>(store: Store, id: K) => (store.get('pref', id) || {}) as Prefs[K]

/** Незавершённая тренировка (самая свежая), если есть. */
export function activeWorkout(store: Store): (Workout & {id: string}) | undefined {
  let best: (Workout & {id: string}) | undefined
  for (const {id, data} of store.list('workout'))
    if (!data.finished && !data.trashedAt && (!best || (data.startedAt || 0) > (best.startedAt || 0))) best = {...data, id}
  return best
}

export function startWorkout(store: Store, options: {
  plan?: Plan & {id: string}; days?: PlanDay[]; date?: string; limit?: number; free?: string; name?: string
}) {
  const date = options.date || today()
  const training = pref(store, 'training')
  const week = phase(training, date)
  const source: PlanItem[] = options.free ? [newItem(options.free)]
    : (options.days || []).flatMap(day => day.items.map(item => ({...item, id: uid()})))
  const chosen = options.limit ? shorten(source, options.limit, training.rest ?? 90) : source
  const days = options.days || []
  const workout: Workout = {
    date, finished: false, startedAt: Date.now(),
    name: options.name || (options.free ? 'Свободная тренировка' : days.map(day => day.name).join(' + ') || 'Тренировка'),
    ...(options.plan ? {planId: options.plan.id} : {}),
    ...(days.length === 1 ? {dayId: days[0].id} : {}),
    ...(options.free || !days.length ? {source: 'free'} : {}),
    ...(week ? {phase: week} : {}),
    gym: currentGym(pref(store, 'gyms')).name,
    items: prepare(chosen, week),
  }
  const id = uid()
  void store.put('workout', id, workout)
  return id
}

/** Последнее выполнение упражнения до этой тренировки. */
export function previousItem(workouts: Finished[], exerciseId: string, excludeId?: string): WorkoutItem | undefined {
  return exerciseHistory(workouts.filter(w => w.id !== excludeId), exerciseId)[0]?.item
}

/**
 * Чем предзаполнить подход: уже введённое → тот же по номеру подход прошлой тренировки (того же типа) →
 * предыдущий подход этой тренировки → цель из программы.
 */
export function prefill(item: WorkoutItem, index: number, previous: WorkoutItem | undefined): Partial<SetEntry> {
  const set = item.sets[index]
  if (!set) return {}
  if (set.weight != null || set.reps != null || set.seconds != null) return set
  const kind = set.kind || 'work'
  const lastSame = previous?.sets.filter(s => s.done && (s.kind || 'work') === kind)[item.sets.slice(0, index).filter(s => (s.kind || 'work') === kind).length]
  const earlier = item.sets.slice(0, index).reverse().find(s => s.done && (s.kind || 'work') === kind)
  const base = earlier || lastSame || previous?.sets.find(s => s.done && (s.kind || 'work') === kind)
  if (timed(item)) return {seconds: base?.seconds ?? item.seconds, distance: base?.distance}
  const targetReps = Number(item.reps.match(/\d+/g)?.at(-1)) || undefined
  if (kind === 'warmup' && !base) {
    const work = previous?.sets.find(s => s.done && (!s.kind || s.kind === 'work'))?.weight ?? item.target
    return {weight: work ? Math.round((work * 0.5) / 2.5) * 2.5 : undefined, reps: targetReps}
  }
  return {weight: base?.weight ?? (kind === 'work' ? item.target : undefined), reps: base?.reps ?? targetReps}
}

export function editWorkout(store: Store, id: string, change: (workout: Workout) => void) {
  return store.update('workout', id, change)
}
export function logSet(store: Store, id: string, itemIndex: number, setIndex: number, values: Partial<SetEntry>) {
  return editWorkout(store, id, workout => {
    const set = workout.items[itemIndex]?.sets[setIndex]
    if (set) Object.assign(set, values, {done: true, at: Date.now()})
  })
}
export function unlogSet(store: Store, id: string, itemIndex: number, setIndex: number) {
  return editWorkout(store, id, workout => {
    const set = workout.items[itemIndex]?.sets[setIndex]
    if (set) { set.done = false; delete set.at }
  })
}
export const addSet = (store: Store, id: string, itemIndex: number, kind?: SetEntry['kind']) =>
  editWorkout(store, id, workout => { workout.items[itemIndex]?.sets.push({done: false, ...(kind && kind !== 'work' ? {kind} : {})}) })
export const addExercise = (store: Store, id: string, names: string[]) =>
  editWorkout(store, id, workout => { workout.items.push(...prepare(names.map(name => newItem(name)))) })
export const swapExercise = (store: Store, id: string, itemIndex: number, name: string) =>
  editWorkout(store, id, workout => { replaceItem(workout.items, itemIndex, name) })

export function finishWorkout(store: Store, id: string) {
  return editWorkout(store, id, workout => {
    // В истории остаётся только сделанное: пустые запланированные подходы и нетронутые упражнения убираются.
    workout.items = workout.items.map(item => ({...item, sets: item.sets.filter(set => set.done)})).filter(item => item.sets.length)
    workout.finished = true
    workout.endedAt = Date.now()
  })
}
export const reopenWorkout = (store: Store, id: string) =>
  editWorkout(store, id, workout => { resume(workout, Date.now()) })
export const trashWorkout = (store: Store, id: string) =>
  editWorkout(store, id, workout => { workout.trashedAt = Date.now() })
export const restoreWorkout = (store: Store, id: string) =>
  editWorkout(store, id, workout => { delete workout.trashedAt })
export const deleteWorkout = (store: Store, id: string) => store.put('workout', id, null)

// ── Программы ──────────────────────────────────────────────────────────────────────────
/** Сохраняет программу; прежняя версия уходит в архив (не больше 12 на программу). */
export function savePlan(store: Store, id: string, plan: Plan) {
  const previous = store.get('plan', id)
  if (previous && JSON.stringify(previous.days) !== JSON.stringify(plan.days)) {
    void store.put('plan', 'ver-' + uid(), {...previous, versionOf: id, archivedAt: Date.now()})
    const versions = store.list('plan').filter(p => p.data.versionOf === id).sort((a, b) => (b.data.archivedAt || 0) - (a.data.archivedAt || 0))
    for (const old of versions.slice(12)) void store.put('plan', old.id, null)
    plan = {...plan, revision: (previous.revision || 1) + 1}
  }
  return store.put('plan', id, plan)
}
export function deletePlan(store: Store, id: string) {
  for (const version of store.list('plan').filter(p => p.data.versionOf === id)) void store.put('plan', version.id, null)
  if (pref(store, 'training').activePlan === id) void store.put('pref', 'training', {...pref(store, 'training'), activePlan: undefined})
  return store.put('plan', id, null)
}
export function activePlan(store: Store): (Plan & {id: string}) | undefined {
  const plans = store.list('plan').filter(p => !p.data.versionOf)
  const id = pref(store, 'training').activePlan
  const found = plans.find(p => p.id === id) || plans[0]
  return found && {...found.data, id: found.id}
}

// ── Библиотека ─────────────────────────────────────────────────────────────────────────
export function toggleFavorite(store: Store, exerciseId: string) {
  const library = pref(store, 'library'), list = library.favorites || []
  return store.put('pref', 'library', {...library, favorites: list.includes(exerciseId) ? list.filter(x => x !== exerciseId) : [exerciseId, ...list]})
}
export function touchRecent(store: Store, names: string[]) {
  const library = pref(store, 'library')
  const ids = names.map(identity)
  return store.put('pref', 'library', {...library, recent: [...ids, ...(library.recent || []).filter(x => !ids.includes(x))].slice(0, 30)})
}
