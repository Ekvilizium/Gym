import {describe, expect, it} from 'vitest'
import type {Finished} from './metrics'
import type {WorkoutItem} from './types'
import {linkNext, monthGrid, moveItem, previousSame, repeatItems, resume, shiftMonth, supersetLabels, unlink} from './workoutEdit'

const item = (id: string, superset?: string): WorkoutItem => ({id, exerciseId: id, name: id, reps: '8', sets: [{done: true, weight: 10, reps: 8}], ...(superset ? {superset} : {})})
const workout = (id: string, date: string, extra: Partial<Finished> = {}): Finished => ({id, date, name: 'Верх', finished: true, items: [], ...extra})

describe('правки тренировки', () => {
  it('суперсет: объединение, метки, разъединение', () => {
    const items = [item('a'), item('b'), item('c'), item('d')]
    expect(linkNext(items, 0)).toBe(true)
    expect(items[0].superset).toBe(items[1].superset)
    expect(supersetLabels(items)).toEqual([{group: 1, letter: 'А', size: 2}, {group: 1, letter: 'Б', size: 2}, undefined, undefined])
    linkNext(items, 1)
    expect(supersetLabels(items)[2]).toEqual({group: 1, letter: 'В', size: 3})
    expect(linkNext(items, 3)).toBe(false)
    unlink(items, 2); unlink(items, 0)
    expect(items.every(x => !x.superset)).toBe(true)
    expect(unlink(items, 0)).toBe(false)
  })
  it('объединение двух суперсетов сливает их', () => {
    const items = [item('a', 'x'), item('b', 'x'), item('c', 'y'), item('d', 'y')]
    linkNext(items, 1)
    expect(new Set(items.map(x => x.superset)).size).toBe(1)
  })
  it('одиночная связка меткой не считается', () => {
    expect(supersetLabels([item('a', 'x'), item('b')])).toEqual([undefined, undefined])
  })
  it('перемещение в пределах списка', () => {
    const list = ['a', 'b', 'c']
    expect(moveItem(list, 0, -1)).toBe(false)
    expect(moveItem(list, 0, 1)).toBe(true)
    expect(list).toEqual(['b', 'a', 'c'])
  })
  it('прошлая тренировка того же дня программы', () => {
    const list = [
      workout('now', '2026-12-29', {planId: 'p', dayId: 'a', endedAt: 5}),
      workout('other', '2026-12-27', {planId: 'p', dayId: 'b'}),
      workout('prev', '2026-12-22', {planId: 'p', dayId: 'a'}),
      workout('old', '2026-12-15', {planId: 'p', dayId: 'a'}),
      workout('trash', '2026-12-25', {planId: 'p', dayId: 'a', trashedAt: 1}),
      workout('later', '2026-12-30', {planId: 'p', dayId: 'a'}),
    ]
    expect(previousSame(list, list[0])?.id).toBe('prev')
    expect(previousSame(list, list[3])).toBeUndefined()
    const free = [workout('f2', '2026-12-29'), workout('f1', '2026-12-20'), workout('g', '2026-12-25', {name: 'Низ'})]
    expect(previousSame(free, free[0])?.id).toBe('f1')
  })
  it('повтор тренировки: пустые подходы, типы сохранены, новые id', () => {
    const source: WorkoutItem[] = [{...item('a'), note: 'локти', sets: [{done: true, kind: 'warmup', weight: 20, reps: 10}, {done: true, weight: 60, reps: 8, rir: 1}]},
      {...item('b'), skipped: true}]
    const copy = repeatItems(source)
    expect(copy).toHaveLength(1)
    expect(copy[0].sets).toEqual([{done: false, kind: 'warmup'}, {done: false}])
    expect(copy[0].id).not.toBe('a')
    expect(copy[0].note).toBe('локти')
  })
  it('сетка месяца с понедельника', () => {
    const grid = monthGrid('2026-12')        // 1 декабря 2026 — вторник
    expect(grid.slice(0, 3)).toEqual([null, '2026-12-01', '2026-12-02'])
    expect(grid.at(-1)).toBe('2026-12-31')
    expect(monthGrid('2027-02').filter(Boolean)).toHaveLength(28)
    expect(shiftMonth('2026-12', 1)).toBe('2027-01')
    expect(shiftMonth('2026-01', -1)).toBe('2025-12')
  })
})

describe('возобновление завершённой тренировки', () => {
  it('сохраняет набранную длительность: после повторного завершения время не считается от исходного старта', () => {
    const started = Date.parse('2026-12-26T18:00:00Z'), now = Date.parse('2026-12-29T16:30:00Z')
    const workout = {finished: true, startedAt: started, endedAt: started + 66 * 60000}
    resume(workout, now)
    expect(workout.finished).toBe(false)
    expect(workout.endedAt).toBeUndefined()
    expect(now - workout.startedAt).toBe(66 * 60000)
  })
  it('без отметок времени только снимает завершение', () => {
    const workout: {finished?: boolean; startedAt?: number; endedAt?: number} = {finished: true}
    resume(workout, 1000)
    expect(workout).toEqual({finished: false})
  })
})
