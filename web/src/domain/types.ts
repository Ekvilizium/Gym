// Модель данных Gym Next (формат 4). Каждая сущность — отдельная синхронизируемая запись.
import type {Mode} from './exerciseMode'
export type {Mode}

export type Kind = 'workout' | 'plan' | 'exercise' | 'body' | 'photo' | 'pref' | 'day'
export type SetKind = 'work' | 'warmup' | 'drop' | 'failure'

/** Один подход. Числа хранятся числами (в формате 3 были строки вида «62,5»). */
export type SetEntry = {
  done: boolean
  kind?: SetKind
  weight?: number
  reps?: number
  rir?: number
  seconds?: number
  distance?: number
  resistance?: number
  incline?: number
  pulse?: number
  /** Время записи подхода, мс. */
  at?: number
}

export type Strategy = 'weight' | 'reps' | 'manual'
export type Prescription = {
  priority?: number
  required?: boolean
  target?: number
  reserve?: number
  rest?: number
  warmups?: number
  alternate?: string
  strategy?: Strategy
  step?: number
}

export type PlanItem = Prescription & {
  id: string
  /** Стабильный идентификатор упражнения — история не рвётся при переименовании. */
  exerciseId: string
  name: string
  sets: number
  reps: string
  mode?: Mode
  seconds?: number
  superset?: string
}
export type PlanDay = {id: string; name: string; focus?: string; weekday?: number; items: PlanItem[]}
export type Plan = {
  name: string
  days: PlanDay[]
  revision?: number
  /** Архивная версия программы: id исходной программы и время архивации. */
  versionOf?: string
  archivedAt?: number
  builtin?: boolean
}

export type WorkoutItem = Omit<PlanItem, 'sets'> & {sets: SetEntry[]; note?: string; skipped?: boolean}
export type Workout = {
  date: string
  name: string
  finished: boolean
  planId?: string
  dayId?: string
  /** 'free' — свободная тренировка без программы. */
  source?: string
  startedAt?: number
  endedAt?: number
  originalDate?: string
  note?: string
  gym?: string
  phase?: string
  /** В корзине с этого момента. */
  trashedAt?: number
  items: WorkoutItem[]
}

export type Body = {date: string; weight?: number; chest?: number; waist?: number; hips?: number; arm?: number; thigh?: number; calf?: number}
export type Photo = {date: string; mediaId: string; note?: string}
export type Food = {id: string; name: string; meal?: string; k?: number; p?: number; f?: number; c?: number}
/** Всё, что привязано к календарному дню: питание, вода, самочувствие. */
export type DayLog = {date: string; food?: Food[]; water?: number; check?: number[]}
export type CustomExercise = {name: string; primary: string; secondary: string[]; equipment: string; mode: Mode}

export type Gym = {
  name: string; bar: number; plates: number[]; equipment: string[]; excluded: string
  step: number; max: number; machines: Record<string, string>
}
export type OrderMode = 'legacy' | 'fixed' | 'cycle' | 'adaptive'

/** Настройки разбиты на разделы, чтобы правки на двух устройствах не конфликтовали. */
export type Prefs = {
  training: {rest?: number; signal?: boolean; mode?: OrderMode; goal?: number; auto?: boolean; activePlan?: string
    steps?: Record<string, number>; cycle?: string; start?: string; keepAwake?: boolean}
  gyms: {list?: Gym[]; current?: number}
  calendar: {planned?: Record<string, {plan: string; day: string}[]>}
  profile: {name?: string; goal?: string; height?: number}
  appearance: {theme?: 'light' | 'dark' | 'auto'}
  nutrition: {k?: number; p?: number; f?: number; c?: number; water?: number}
  library: {favorites?: string[]; recent?: string[]}
}
export type PrefId = keyof Prefs

export type DataOf = {workout: Workout; plan: Plan; exercise: CustomExercise; body: Body; photo: Photo; day: DayLog; pref: Record<string, unknown>}

export type Rec<K extends Kind = Kind> = {
  kind: K
  id: string
  /** Ревизия сервера, на которой основана локальная версия (0 — запись ещё не была на сервере). */
  rev: number
  data: DataOf[K] | null
  /** Локальное время последней правки. */
  at: number
  /** Есть неотправленные изменения. */
  dirty?: boolean
}

export const uid = () => crypto.randomUUID()
export const today = (now = new Date()) =>
  new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10)
export const shiftDate = (date: string, days: number) =>
  new Date(Date.parse(date) + days * 86400000).toISOString().slice(0, 10)
