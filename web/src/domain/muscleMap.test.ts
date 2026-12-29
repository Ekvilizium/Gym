import {describe, expect, it} from 'vitest'
import {identity} from './exerciseDatabase'
import type {Finished} from './metrics'
import {breakdown, growth, modeValue, muscleRows, plannedSets, sortRows, subArea} from './muscleMap'
import type {PlanItem, SetEntry, WorkoutItem} from './types'

const sets = (n: number, extra: Partial<SetEntry> = {}): SetEntry[] => Array.from({length: n}, () => ({done: true, weight: 50, reps: 8, ...extra}))
const item = (name: string, list: SetEntry[]): WorkoutItem => ({id: name, exerciseId: identity(name), name, reps: '8–12', sets: list})
const workout = (id: string, date: string, items: WorkoutItem[], extra: Partial<Finished> = {}): Finished =>
  ({id, date, name: 'Тренировка', finished: true, items, ...extra})
const planItem = (name: string, count: number): PlanItem => ({id: name, exerciseId: identity(name), name, sets: count, reps: '8–12'})
const find = (rows: ReturnType<typeof muscleRows>, name: string) => rows.find(r => r.name === name)!

describe('карта нагрузки', () => {
  const history = [
    workout('a', '2026-12-28', [item('Жим штанги лёжа', [...sets(3), ...sets(1, {kind: 'warmup'}), {done: false}]), item('Румынская тяга', sets(2))]),
    workout('b', '2026-12-20', [item('Жим штанги лёжа', sets(5))]),
    workout('c', '2026-11-01', [item('Тяга верхнего блока', sets(4))]),
    workout('d', '2026-12-27', [item('Жим штанги лёжа', sets(9))], {trashedAt: 1}),
    workout('e', '2026-12-27', [item('Жим штанги лёжа', sets(9))], {finished: false}),
    workout('f', '2026-12-30', [item('Жим штанги лёжа', sets(9))]),
  ]
  const rows = muscleRows(history, '2026-12-29', 7)

  it('считает только рабочие подходы завершённых тренировок в периоде', () => {
    expect(find(rows, 'Грудь').direct).toBe(3)
    expect(find(rows, 'Ноги').direct).toBe(2)
    expect(find(rows, 'Спина').direct).toBe(0)
    expect(rows.map(r => r.name)).toHaveLength(11)
  })
  it('косвенная нагрузка — половина подхода вспомогательной группе', () => {
    expect(find(rows, 'Трицепс').indirect).toBe(1.5)
    expect(find(rows, 'Плечи').indirect).toBe(1.5)
    expect(find(rows, 'Спина').indirect).toBe(1)
  })
  it('предыдущий равный период и рост', () => {
    expect(find(rows, 'Грудь').previous).toBe(5)
    expect(growth(3, 5)).toEqual({diff: -2, percent: -40})
    expect(growth(4, 0)).toEqual({diff: 4, percent: null})
  })
  it('давность считается по всей истории, а не только по периоду', () => {
    expect(find(rows, 'Грудь').days).toBe(1)
    expect(find(rows, 'Спина').days).toBe(58)
    expect(find(rows, 'Шея').days).toBeNull()
  })
  it('перечисляет упражнения, давшие нагрузку', () => {
    expect(find(rows, 'Грудь').exercises).toEqual([{name: 'Жим штанги лёжа', sets: 3}])
  })
  it('неизвестное упражнение попадает в «Другие» только при нагрузке', () => {
    const other = muscleRows([workout('x', '2026-12-29', [item('Танец с бубном', sets(2))])], '2026-12-29', 7)
    expect(other.at(-1)).toMatchObject({name: 'Другие', direct: 2})
  })
  it('подходы программы по группам', () => {
    const plan = {days: [
      {id: 'a', name: 'А', items: [planItem('Жим штанги лёжа', 4), planItem('Тяга верхнего блока', 3)]},
      {id: 'b', name: 'Б', items: [planItem('Жим штанги лёжа', 2)]}]}
    expect(plannedSets(plan).get('Грудь')).toBe(6)
    expect(plannedSets(undefined).size).toBe(0)
    expect(find(muscleRows(history, '2026-12-29', 7, plan), 'Спина').planned).toBe(3)
  })
  it('величина режима и сортировка', () => {
    const chest = find(rows, 'Грудь'), back = find(rows, 'Спина')
    expect(modeValue(chest, 'fact', 7)).toBe(3)
    expect(modeValue(find(rows, 'Плечи'), 'indirect', 7)).toBe(1.5)
    expect(modeValue(chest, 'growth', 7)).toBe(0)
    expect(modeValue(chest, 'recency', 7)).toBe(13)
    expect(modeValue(back, 'recency', 7)).toBe(0)
    expect(sortRows(rows, 'fact', 7).slice(0, 2).map(r => r.name)).toEqual(['Грудь', 'Ноги'])
  })
  it('части плеч и ног по названию', () => {
    expect(subArea('Махи гантелями в стороны', 'Плечи')).toBe('Средняя дельта')
    expect(subArea('Обратные разведения в тренажёре', 'Плечи')).toBe('Задняя дельта')
    expect(subArea('Жим гантелей сидя', 'Плечи')).toBe('Передняя дельта')
    expect(subArea('Румынская тяга', 'Ноги')).toBe('Задняя поверхность бедра')
    expect(subArea('Приседания со штангой', 'Ноги')).toBe('Квадрицепсы')
    expect(subArea('Жим штанги лёжа', 'Грудь')).toBe('Грудь')
    expect(breakdown([{name: 'Жим ног', sets: 3}, {name: 'Приседания со штангой', sets: 4}, {name: 'Сгибание ног лёжа', sets: 2}], 'Ноги'))
      .toEqual([{name: 'Квадрицепсы', sets: 7}, {name: 'Задняя поверхность бедра', sets: 2}])
  })
})
