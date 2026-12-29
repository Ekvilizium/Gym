import {describe, expect, it} from 'vitest'
import {clampSetting, clampSets, cleanPlan, copyPlan, describeLoad, linkedToNext, move, samePlan, tidySupersets, toggleLink} from './planEdit'
import {newItem} from './planning'
import type {Plan, PlanItem} from './types'

const item = (id: string, superset?: string): PlanItem => ({id, exerciseId: id, name: id, sets: 3, reps: '8–12', ...(superset ? {superset} : {})})
const groups = (items: PlanItem[]) => items.map(x => x.superset || '-')
const counter = () => { let n = 0; return () => 'n' + ++n }

describe('правки программы', () => {
  it('move переставляет элемент и не выходит за границы', () => {
    expect(move(['a', 'b', 'c'], 0, 2)).toEqual(['b', 'c', 'a'])
    expect(move(['a', 'b', 'c'], 2, -5)).toEqual(['c', 'a', 'b'])
    const list = ['a', 'b']
    expect(move(list, 1, 9)).toBe(list)
  })

  it('связывает соседние упражнения в суперсет и разрывает связь', () => {
    const id = counter()
    let items = [item('a'), item('b'), item('c'), item('d')]
    items = toggleLink(items, 0, id)
    expect(groups(items)).toEqual(['n1', 'n1', '-', '-'])
    expect(linkedToNext(items, 0)).toBe(true)
    expect(linkedToNext(items, 1)).toBe(false)
    items = toggleLink(items, 1, id)
    expect(groups(items)).toEqual(['n1', 'n1', 'n1', '-'])
    items = toggleLink(items, 0, id)
    expect(groups(items)).toEqual(['-', 'n2', 'n2', '-'])
    items = toggleLink(items, 1, id)
    expect(groups(items)).toEqual(['-', '-', '-', '-'])
    expect(toggleLink(items, 3, id)).toBe(items)
  })

  it('объединяет две группы при связывании на стыке', () => {
    const items = toggleLink([item('a', 'x'), item('b', 'x'), item('c', 'y'), item('d', 'y')], 1, counter())
    expect(groups(items)).toEqual(['x', 'x', 'x', 'x'])
  })

  it('tidySupersets убирает одиночек и разделяет разорванные группы', () => {
    const id = counter()
    expect(groups(tidySupersets([item('a', 'x'), item('b'), item('c', 'x')], id))).toEqual(['-', '-', '-'])
    expect(groups(tidySupersets([item('a', 'x'), item('b', 'x'), item('c'), item('d', 'x'), item('e', 'x')], id))).toEqual(['x', 'x', '-', 'n1', 'n1'])
    const clean = [item('a', 'x'), item('b', 'x'), item('c')]
    expect(tidySupersets(clean, id)).toBe(clean)
  })

  it('копия программы получает новые идентификаторы и сохраняет суперсеты', () => {
    const plan: Plan = {name: 'А', revision: 4, days: [{id: 'd', name: 'День', weekday: 1, items: [item('a', 'x'), item('b', 'x'), item('c')]}]}
    const copy = copyPlan(plan, 'А · копия')
    expect(copy).toMatchObject({name: 'А · копия', days: [{name: 'День', weekday: 1}]})
    expect(copy.revision).toBeUndefined()
    expect(copy.days[0].id).not.toBe('d')
    const [a, b, c] = copy.days[0].items
    expect([a.id, b.id, c.id].some(id => ['a', 'b', 'c'].includes(id))).toBe(false)
    expect(a.exerciseId).toBe('a')
    expect(a.superset).toBeTruthy()
    expect(a.superset).toBe(b.superset)
    expect(a.superset).not.toBe('x')
    expect(c.superset).toBeUndefined()
    expect(plan.days[0].items[0].id).toBe('a')
  })

  it('границы значений', () => {
    expect(clampSets(0)).toBe(1)
    expect(clampSets(99)).toBe(30)
    expect(clampSets(3.6)).toBe(4)
    expect(clampSetting('priority', 9)).toBe(5)
    expect(clampSetting('warmups', 10.4)).toBe(10)
    expect(clampSetting('target', 62.5)).toBe(62.5)
    expect(clampSetting('rest', 5000)).toBe(900)
    expect(clampSetting('step', undefined)).toBeUndefined()
  })

  it('cleanPlan чистит названия, диапазоны и лишние поля', () => {
    const plank = {...newItem('Планка'), seconds: 0}
    const bench = {...newItem('Жим штанги лёжа'), sets: 55, reps: '  ', seconds: 40, alternate: ' ', required: false, rest: undefined, superset: 'solo'}
    const plan = cleanPlan({name: '  Моя   программа ', revision: 2, days: [{id: 'd', name: ' ', focus: ' ', weekday: -1, items: [plank, bench]}]})
    expect(plan.name).toBe('Моя программа')
    expect(plan.revision).toBe(2)
    expect(plan.days[0]).toMatchObject({id: 'd', name: 'День 1'})
    expect('focus' in plan.days[0] || 'weekday' in plan.days[0]).toBe(false)
    expect(plan.days[0].items[0].seconds).toBe(30)
    const saved = plan.days[0].items[1]
    expect(saved).toMatchObject({sets: 30, reps: '8–12', exerciseId: 'Barbell_Bench_Press_-_Medium_Grip'})
    for (const key of ['seconds', 'alternate', 'required', 'rest', 'superset']) expect(key in saved, key).toBe(false)
    expect(cleanPlan({name: ' ', days: []}).name).toBe('Моя программа')
  })

  it('samePlan сравнивает название и дни, но не служебные поля', () => {
    const plan: Plan = {name: 'А', days: [{id: 'd', name: 'День', items: [item('a')]}]}
    expect(samePlan(plan, {...structuredClone(plan), revision: 7})).toBe(true)
    expect(samePlan(plan, {...plan, name: 'Б'})).toBe(false)
    expect(samePlan(plan, {...plan, days: [{...plan.days[0], items: [{...item('a'), sets: 4}]}]})).toBe(false)
  })

  it('describeLoad перечисляет только заданное', () => {
    expect(describeLoad(item('a'))).toEqual([])
    expect(describeLoad({...item('a'), priority: 3, rest: 120, target: 62.5, required: true, strategy: 'manual'}))
      .toEqual(['приоритет 3', 'отдых 120 с', 'цель 62,5 кг', 'вручную', 'обязательное'])
  })
})
