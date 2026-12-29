import {describe, expect, it} from 'vitest'
import {identity} from './exerciseDatabase'
import {clampGoal, energyTonnage, exerciseInsights, missedPlanned, plateau, tonnageChange, weekGoal} from './insights'
import {historyIndex} from './analytics'
import type {Finished} from './metrics'
import {baseGym} from './planning'
import type {Plan, PlanItem, SetEntry, WorkoutItem} from './types'

const BENCH = 'Жим штанги лёжа', SQUAT = 'Приседания со штангой', ROW = 'Тяга штанги в наклоне'
const done = (weight: number, reps: number, extra: Partial<SetEntry> = {}): SetEntry => ({done: true, weight, reps, ...extra})
const item = (sets: SetEntry[], name = BENCH, reps = '6–8'): WorkoutItem => ({id: 'i', exerciseId: identity(name), name, reps, sets})
const workout = (id: string, date: string, items: WorkoutItem[], extra: Partial<Finished> = {}): Finished =>
  ({id, date, name: 'Жим', finished: true, planId: 'p', dayId: 'a', startedAt: 0, endedAt: 3600000, items, ...extra})
const planItem = (name: string, reps = '6–8'): PlanItem => ({id: name, exerciseId: identity(name), name, sets: 3, reps})
const plan: Plan & {id: string} = {id: 'p', name: 'Верх', days: [{id: 'a', name: 'Жим', items: [planItem(BENCH), planItem(ROW)]}]}
const gym = baseGym()
const kinds = (list: ReturnType<typeof exerciseInsights>) => Object.fromEntries(list.map(i => [i.name, i.kind]))

describe('что проверить', () => {
  it('цель недели считает тренировки с понедельника и ограничивает цель 1–14', () => {
    // 2026-03-11 — среда
    const list = [workout('a', '2026-03-09', []), workout('b', '2026-03-11', []), workout('c', '2026-03-08', []), workout('d', '2026-03-10', [], {trashedAt: 1})]
    expect(weekGoal(list, '2026-03-11', 4)).toEqual({done: 2, goal: 4, left: 2, daysLeft: 4})
    expect(clampGoal(40)).toBe(14)
    expect(clampGoal(0)).toBe(3)
    expect(clampGoal(-2)).toBe(1)
  })

  it('тоннаж 7 дней к предыдущим 7', () => {
    const list = [workout('a', '2026-03-10', [item([done(100, 10)])]), workout('b', '2026-03-03', [item([done(100, 8)])]), workout('c', '2026-02-20', [item([done(100, 50)])])]
    expect(tonnageChange(list, '2026-03-11')).toMatchObject({now: 1000, before: 800, change: 25, count: 1, countBefore: 1})
    expect(tonnageChange([list[0]], '2026-03-11').change).toBeNull()
  })

  it('можно прибавить, давно не выполнялось и упражнение программы без записей', () => {
    const list = [workout('a', '2026-03-10', [item([done(60, 8, {rir: 2}), done(60, 8, {rir: 1})])]),
      workout('b', '2026-01-10', [item([done(100, 5)], SQUAT)]), workout('c', '2026-01-05', [item([done(100, 5)], SQUAT)]), workout('d', '2026-01-02', [item([done(100, 5)], SQUAT)])]
    const withSquat = {...plan, days: [{...plan.days[0], items: [...plan.days[0].items, planItem(SQUAT)]}]}
    const out = exerciseInsights(list, {date: '2026-03-11', plan: withSquat, gym})
    expect(kinds(out)).toEqual({[BENCH]: 'increase', [SQUAT]: 'stale', [ROW]: 'stale'})
    expect(out.find(i => i.kind === 'increase')).toMatchObject({weight: 62.5, last: '2026-03-10'})
    expect(out.find(i => i.name === ROW)!.last).toBeUndefined()
    // автоподсказки выключены — «можно прибавить» не показывается
    expect(kinds(exerciseInsights(list, {date: '2026-03-11', plan: withSquat, gym, training: {auto: false}}))[BENCH]).toBeUndefined()
  })

  it('спад и плато', () => {
    const falling = [80, 80, 72.5, 70].map((w, i) => workout('f' + i, `2026-03-0${i + 1}`, [item([done(w, 5)])]))
    expect(exerciseInsights(falling, {date: '2026-03-05', gym})[0]).toMatchObject({kind: 'down', name: BENCH})
    const flat = [1, 2, 3, 4].map(i => workout('p' + i, `2026-03-0${i}`, [item([done(80, 6), done(80, 5)])]))
    expect(exerciseInsights(flat, {date: '2026-03-05', gym})[0]).toMatchObject({kind: 'plateau', weight: 80, reps: 6})
    expect(plateau(historyIndex(flat.slice(1)).get(identity(BENCH))!)).toBeNull()
    const moving = [...flat.slice(0, 3), workout('p9', '2026-03-04', [item([done(80, 7), done(80, 5)])])]
    expect(exerciseInsights(moving, {date: '2026-03-05', gym})).toEqual([])
  })

  it('часто пропускается: нет в двух из последних тренировок дня программы', () => {
    const list = [workout('a', '2026-03-01', [item([done(60, 7)]), item([done(50, 7)], ROW)]), workout('b', '2026-03-03', [item([done(60, 6)])]),
      workout('c', '2026-03-05', [item([done(60, 7)]), item([done(50, 7)], ROW)]), workout('d', '2026-03-07', [item([done(61, 7)])])]
    const out = exerciseInsights(list, {date: '2026-03-08', plan, gym})
    expect(out).toEqual([expect.objectContaining({kind: 'skipped', name: ROW, missed: 2, of: 4})])
  })

  it('мало данных — подсказок нет', () => {
    expect(exerciseInsights([], {date: '2026-03-08', plan, gym})).toEqual([])
    expect(exerciseInsights([workout('a', '2026-03-07', [item([done(60, 6)])])], {date: '2026-03-08', plan, gym})).toEqual([])
  })

  it('пропущенные записи календаря за 30 дней', () => {
    const planned = {'2026-03-01': [{plan: 'p', day: 'a'}, {plan: 'p', day: 'b'}], '2026-03-05': [{plan: 'p', day: 'a'}],
      '2026-03-08': [{plan: 'p', day: 'a'}], '2026-01-01': [{plan: 'p', day: 'a'}], '2026-03-20': [{plan: 'p', day: 'a'}]}
    const list = [workout('a', '2026-03-01', []), workout('b', '2026-03-05', [], {trashedAt: 1})]
    expect(missedPlanned(list, planned, '2026-03-08')).toEqual([{date: '2026-03-05', plan: 'p', day: 'a'}, {date: '2026-03-01', plan: 'p', day: 'b'}])
    expect(missedPlanned(list, undefined, '2026-03-08')).toEqual([])
  })

  it('энергия и тоннаж — только при пяти оценённых тренировочных днях', () => {
    const list = [1, 2, 3, 4, 5].map(i => workout('e' + i, `2026-03-0${i}`, [item([done(100, i <= 2 ? 10 : 20)])]))
    const energy = new Map([['2026-03-01', 2], ['2026-03-02', 2], ['2026-03-03', 4], ['2026-03-04', 4], ['2026-03-05', 5], ['2026-03-06', 1]])
    expect(energyTonnage(list.slice(0, 4), energy)).toBeNull()
    expect(energyTonnage(list, energy)).toEqual({days: 5, rows: [{level: 2, count: 2, average: 1000}, {level: 4, count: 2, average: 2000}, {level: 5, count: 1, average: 2000}]})
  })
})
