// Готовые программы: каталог шаблонов и превращение шаблона в программу пользователя.
import {newItem} from './planning'
import {uid, type Plan, type PlanDay} from './types'

export const TEMPLATE_CATEGORIES = ['Женские', 'Мужские', 'Универсальные', 'Точечные тренировки'] as const
export type TemplateCategory = typeof TEMPLATE_CATEGORIES[number]
export type TemplateLevel = 'Начальный' | 'Средний' | 'Продвинутый'
export type TemplateItem = {name: string; sets: number; reps: string}
export type TemplateDay = {name: string; focus?: string; weekday?: number; items: TemplateItem[]}
export type Template = {
  id: string
  name: string
  category: TemplateCategory
  goal: string
  level: TemplateLevel
  equipment: string
  /** Упражнение, фото которого служит обложкой. */
  cover: string
  /** Короткий комплекс на одну группу мышц: без привязки к дню недели. */
  short?: boolean
  days: TemplateDay[]
}

const NAMES = [
  'Жим штанги лёжа', 'Жим гантелей на наклонной скамье', 'Сведение рук в кроссовере', 'Тяга верхнего блока', 'Горизонтальная тяга блока',
  'Тяга Т-грифа с упором грудью', 'Жим гантелей сидя', 'Разведение гантелей в стороны', 'Обратная бабочка', 'Подъём гантелей на бицепс',
  'Молотки с гантелями', 'Разгибание рук с канатом', 'Разгибание рук из-за головы', 'Приседания', 'Жим ногами', 'Болгарские выпады',
  'Сгибание ног сидя', 'Разгибание ног', 'Ягодичный мост', 'Подъём на носки', 'Скручивания на блоке', 'Отжимания', 'Подтягивания',
  'Тяга гантели в наклоне', 'Скручивания', 'Французский жим',
]
const PRESS = new Set([20, 24])   // упражнения на пресс всегда идут в 12–15 повторов

type Block = readonly [focus: string, exercises: readonly number[]]
const push: Block = ['Жимовые', [0, 1, 6, 7, 11]], pull: Block = ['Тяговые', [3, 4, 8, 9, 10]], legs: Block = ['Ноги', [13, 14, 16, 19, 20]],
  upper: Block = ['Верх тела', [0, 3, 4, 6, 9, 11]], lower: Block = ['Низ тела', [14, 15, 16, 18, 19]],
  full: Block = ['Всё тело', [14, 0, 3, 6, 18, 20]], fullB: Block = ['Всё тело B', [13, 1, 4, 7, 16, 20]],
  glute: Block = ['Ягодицы', [18, 15, 14, 16]], gluteB: Block = ['Ягодицы B', [18, 13, 15, 19]],
  chest: Block = ['Грудь', [0, 1, 2, 11]], back: Block = ['Спина', [3, 4, 5, 8, 9]], arms: Block = ['Руки', [9, 10, 11, 12]],
  shoulder: Block = ['Плечи', [6, 7, 8, 12]], quad: Block = ['Квадрицепсы', [13, 14, 17, 19]],
  home: Block = ['Дома', [21, 23, 15, 18, 24]], db: Block = ['Гантели', [1, 23, 6, 15, 9, 25]], core: Block = ['Всё тело и пресс', [14, 21, 4, 18, 20, 24]]

/** Дни недели (0 — воскресенье) для программы на N тренировок. */
const SCHEDULE: Record<number, number[]> = {1: [1], 2: [1, 4], 3: [1, 3, 5], 4: [1, 2, 4, 5], 5: [1, 2, 3, 5, 6], 6: [1, 2, 3, 4, 5, 6]}

type Options = {equipment?: string; strength?: boolean; short?: boolean}
function build(id: string, name: string, category: TemplateCategory, goal: string, level: TemplateLevel, blocks: Block[], cover: number, options: Options = {}): Template {
  return {
    id, name, category, goal, level, equipment: options.equipment || 'Зал', cover: NAMES[cover], ...(options.short ? {short: true} : {}),
    days: blocks.map(([focus, ids], index): TemplateDay => ({
      name: focus, focus: options.short ? undefined : focus,
      ...(options.short ? {} : {weekday: SCHEDULE[blocks.length][index]}),
      items: ids.map((n, j) => ({
        name: NAMES[n], sets: level === 'Начальный' ? 2 : 3,
        reps: options.strength && j < 2 ? '5–6' : PRESS.has(n) ? '12–15' : j < 2 ? '8–10' : '10–15',
      })),
    })),
  }
}

const HOME = {equipment: 'Гантели и скамья'}
const SHORT: [id: string, name: string, goal: string, exercises: number[], cover: number][] = [
  ['short-abs', 'Пресс · короткая тренировка', 'Пресс', [20, 24], 20],
  ['short-chest', 'Грудь · базовый комплекс', 'Грудь', [0, 1, 2], 0],
  ['short-back', 'Спина · короткая тренировка', 'Спина', [3, 4, 5], 3],
  ['short-shoulders', 'Плечи · три пучка', 'Плечи', [6, 7, 8], 7],
  ['short-biceps', 'Бицепс · короткая тренировка', 'Бицепс', [9, 10], 9],
  ['short-triceps', 'Трицепс · короткая тренировка', 'Трицепс', [11, 12], 11],
  ['short-glutes', 'Ягодицы · короткая тренировка', 'Ягодицы', [18, 15], 18],
  ['short-quads', 'Квадрицепсы · короткая тренировка', 'Ноги', [14, 17], 14],
  ['short-hamstrings', 'Задняя поверхность бедра', 'Ноги', [16, 18], 16],
  ['short-calves', 'Икры · короткая тренировка', 'Икры', [19], 19],
  ['short-arms', 'Руки · бицепс и трицепс', 'Руки', [9, 11, 10], 9],
  ['short-chest-home', 'Грудь · дома', 'Грудь', [21, 1], 1],
]

/** Прежняя встроенная программа: теперь обычный шаблон, который можно менять и удалять. */
const BASE: Template = {
  id: 'base', name: 'Верх A / Верх B / Ноги', category: 'Универсальные', goal: 'Набор массы', level: 'Средний', equipment: 'Зал', cover: 'Жим штанги лёжа',
  days: [
    {name: 'Верх A', focus: 'Грудь и трицепс', weekday: 2, items: [
      ['Жим штанги лёжа', 4, '6–8'], ['Жим гантелей под углом 30°', 3, '8–12'], ['Тяга верхнего блока', 4, '8–12'], ['Горизонтальная тяга блока', 3, '8–12'],
      ['Сведение рук в кроссовере', 3, '12–15'], ['Разведение гантелей в стороны', 4, '12–20'], ['Разгибание рук с канатом', 3, '10–15'],
      ['Разгибание рук из-за головы', 3, '10–15'], ['Подъём гантелей на бицепс', 3, '10–12'], ['Жим ногами', 3, '10–12']]},
    {name: 'Верх B', focus: 'Спина, плечи и бицепс', weekday: 4, items: [
      ['Подтягивания или тяга верхнего блока', 4, '6–10'], ['Тяга Т-грифа с упором грудью', 4, '8–12'], ['Жим гантелей на наклонной скамье', 4, '8–12'],
      ['Жим гантелей сидя', 3, '8–12'], ['Разведение гантелей в стороны', 4, '12–20'], ['Обратная бабочка', 3, '12–20'], ['Подъём EZ-штанги на бицепс', 3, '8–12'],
      ['Молотки с гантелями', 3, '10–12'], ['Разгибание рук на блоке', 3, '10–15'], ['Сгибание ног сидя', 3, '10–15']]},
    {name: 'Ноги', focus: 'Ноги и пресс', weekday: 6, items: [
      ['Приседания или гакк-приседания', 4, '8–12'], ['Жим ногами', 3, '10–12'], ['Болгарские выпады', 3, '10–12'], ['Сгибание ног сидя', 4, '10–15'],
      ['Разгибание ног', 3, '12–15'], ['Ягодичный мост', 3, '10–12'], ['Подъём на носки', 4, '15–20'], ['Скручивания на блоке', 3, '12–20']]},
  ].map(day => ({...day, items: (day.items as [string, number, string][]).map(([name, sets, reps]) => ({name, sets, reps}))})),
}

export const TEMPLATES: Template[] = [
  BASE,
  build('w-start', 'Старт в зале', 'Женские', 'Общая форма', 'Начальный', [full, fullB, full], 18),
  build('w-fat-loss', 'Снижение веса · силовая база', 'Женские', 'Снижение веса', 'Начальный', [full, core, fullB], 14),
  build('w-glutes-3', 'Ягодицы · 3 дня', 'Женские', 'Ягодицы', 'Средний', [glute, upper, gluteB], 18),
  build('w-glutes-legs-4', 'Ягодицы и ноги · 4 дня', 'Женские', 'Ягодицы', 'Средний', [glute, upper, lower, upper], 15),
  build('w-upper-lower-4', 'Верх и низ · 4 дня', 'Женские', 'Общая форма', 'Средний', [upper, lower, upper, glute], 14),
  build('w-quads', 'Ноги и квадрицепсы', 'Женские', 'Ноги', 'Средний', [quad, upper, glute], 17),
  build('w-posture', 'Верх тела и осанка', 'Женские', 'Спина', 'Начальный', [upper, lower, back], 4),
  build('w-home-db', 'Дома · гантели', 'Женские', 'Общая форма', 'Начальный', [db, home, db], 6, HOME),
  build('m-strength-3', 'Силовая база · 3 дня', 'Мужские', 'Сила', 'Начальный', [full, fullB, full], 0, {strength: true}),
  build('m-mass-full', 'Масса · Full Body', 'Мужские', 'Набор массы', 'Начальный', [full, fullB, full], 0),
  build('m-mass-upper-lower', 'Масса · верх/низ', 'Мужские', 'Набор массы', 'Средний', [upper, lower, upper, legs], 0),
  build('m-ppl-3', 'Push Pull Legs · 3 дня', 'Мужские', 'Набор массы', 'Средний', [push, pull, legs], 6),
  build('m-ppl-6', 'Push Pull Legs · 6 дней', 'Мужские', 'Набор массы', 'Продвинутый', [push, pull, legs, push, pull, legs], 5),
  build('m-chest', 'Грудь в приоритете', 'Мужские', 'Грудь', 'Средний', [chest, back, legs, upper], 0),
  build('m-back', 'Широкая спина', 'Мужские', 'Спина', 'Средний', [back, push, legs, pull], 3),
  build('m-shoulders', 'Плечи в приоритете', 'Мужские', 'Плечи', 'Средний', [shoulder, pull, legs, push], 7),
  build('m-arms', 'Руки в приоритете', 'Мужские', 'Руки', 'Средний', [arms, legs, upper, arms], 9),
  build('m-legs', 'Мощные ноги', 'Мужские', 'Ноги', 'Средний', [quad, upper, lower], 14),
  build('m-split-5', 'Классический сплит · 5 дней', 'Мужские', 'Набор массы', 'Продвинутый', [chest, back, legs, shoulder, arms], 1),
  build('m-cut', 'Сохранение мышц при снижении веса', 'Мужские', 'Снижение веса', 'Средний', [upper, lower, fullB], 0),
  build('u-two-days', 'Два дня в неделю', 'Универсальные', 'Общая форма', 'Начальный', [full, fullB], 14),
  build('u-db-full', 'Гантели · всё тело', 'Универсальные', 'Общая форма', 'Начальный', [db, db, db], 23, HOME),
  build('u-strength-upper-lower', 'Силовая · верх/низ', 'Универсальные', 'Сила', 'Средний', [upper, lower, upper, legs], 0, {strength: true}),
  build('u-core', 'Корпус и общая форма', 'Универсальные', 'Пресс', 'Начальный', [core, fullB, core], 20),
  ...SHORT.map(([id, name, goal, ids, cover]) =>
    build(id, name, 'Точечные тренировки', goal, 'Начальный', [[goal, ids]], cover, {short: true, ...(id === 'short-chest-home' ? HOME : {})})),
]

export const TEMPLATE_GOALS = [...new Set(TEMPLATES.map(template => template.goal))]

export const TEMPLATE_SOURCES: {title: string; url: string}[] = [
  {title: 'Muscle & Fitness · тренировочные сплиты', url: 'https://www.muscleandfitness.com/workout-plan/workouts/workout-routines/complete-mf-beginners-training-guide-plan/'},
  {title: 'Muscle & Strength · верх и низ тела', url: 'https://cdn.muscleandstrength.com/workouts/10-week-upper-lower-workout-for-women'},
  {title: 'Muscle & Strength · женские программы', url: 'https://cdn.muscleandstrength.com/workouts/muscle-and-strength-womens-workout'},
  {title: 'ACSM · рекомендации по силовым тренировкам', url: 'https://acsm.org/wp-content/uploads/2026/03/Resistance-Training-Position-Stand-infographic.pdf'},
]

export function filterTemplates(category: string, goal: string) {
  return TEMPLATES.filter(template => (!category || template.category === category) && (!goal || template.goal === goal))
}

/** Программа пользователя из шаблона: свежие идентификаторы дней и упражнений. */
export function planFromTemplate(template: Template): Plan {
  return {
    name: template.name,
    days: template.days.map((day): PlanDay => ({
      id: uid(), name: day.name, ...(day.focus ? {focus: day.focus} : {}), ...(day.weekday != null ? {weekday: day.weekday} : {}),
      items: day.items.map(item => newItem(item.name, item.sets, item.reps)),
    })),
  }
}
