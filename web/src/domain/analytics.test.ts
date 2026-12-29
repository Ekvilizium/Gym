import {describe, expect, it} from 'vitest'
import {bodyweightSummary, cardioSummary, heatmap, historyIndex, periodRange, recordIndex, series, topExercises} from './analytics'
import {identity} from './exerciseDatabase'
import {exerciseHistory, recordsIn, type Finished} from './metrics'
import {shiftDate, type SetEntry, type WorkoutItem} from './types'

const done = (weight: number, reps: number, extra: Partial<SetEntry> = {}): SetEntry => ({done: true, weight, reps, ...extra})
const item = (sets: SetEntry[], name = 'Жим штанги лёжа', reps = '6–8'): WorkoutItem => ({id: 'i', exerciseId: identity(name), name, reps, sets})
const workout = (id: string, date: string, items: WorkoutItem[], extra: Partial<Finished> = {}): Finished =>
  ({id, date, name: 'Тренировка', finished: true, startedAt: 0, endedAt: 3600000, items, ...extra})

describe('аналитика', () => {
  it('индекс истории совпадает с exerciseHistory', () => {
    const list = [workout('a', '2026-01-01', [item([done(60, 8)])]), workout('b', '2026-01-05', [item([done(62.5, 8)]), item([done(100, 5)], 'Приседания со штангой')]),
      workout('t', '2026-01-06', [item([done(200, 1)])], {trashedAt: 1}), workout('d', '2026-01-07', [item([done(70, 8)])], {finished: false})]
    const index = historyIndex(list)
    expect(index.get(identity('Жим штанги лёжа'))!.map(e => e.workout.id)).toEqual(exerciseHistory(list, identity('Жим штанги лёжа')).map(e => e.workout.id))
    expect(index.get(identity('Приседания со штангой'))).toHaveLength(1)
  })

  it('рекорды за один проход совпадают с recordsIn на случайной истории', () => {
    let seed = 7
    const rnd = (n: number) => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor(seed / 65536) % n }
    const names = ['Жим штанги лёжа', 'Приседания со штангой', 'Планка', 'Подтягивания']
    const list: Finished[] = Array.from({length: 120}, (_, i) => workout('w' + i, shiftDate('2026-01-01', rnd(70)),
      Array.from({length: 1 + rnd(3)}, () => item(Array.from({length: 1 + rnd(4)}, () =>
        ({done: rnd(6) > 0, weight: rnd(5) ? 40 + rnd(12) * 2.5 : 0, reps: 1 + rnd(14), ...(rnd(5) ? {} : {kind: 'warmup' as const})})), names[rnd(names.length)])),
      {endedAt: i, ...(rnd(15) ? {} : {trashedAt: 1})}))
    const index = recordIndex(list)
    let total = 0
    for (const w of list.filter(x => !x.trashedAt)) {
      const expected = recordsIn(list, w)
      total += expected.length
      expect(index.get(w.id) || []).toEqual(expected)
    }
    expect(total).toBeGreaterThan(5)
  })

  it('период и предыдущий равный период', () => {
    expect(periodRange(7, '2026-03-14')).toEqual({from: '2026-03-08', to: '2026-03-14', prevFrom: '2026-03-01', prevTo: '2026-03-07'})
    expect(periodRange(0, '2026-03-14').prevFrom).toBe('')
  })

  it('точки графика отмечают превышение прежнего максимума, первое выполнение не рекорд', () => {
    const list = [workout('a', '2026-01-01', [item([done(60, 8)])]), workout('b', '2026-01-05', [item([done(65, 6)])]),
      workout('c', '2026-01-09', [item([done(62.5, 8)])]), workout('d', '2026-01-12', [item([done(70, 12)])])]
    const entries = historyIndex(list).get(identity('Жим штанги лёжа'))!
    expect(series(entries, 'weight').map(p => [p.y, p.mark])).toEqual([[60, false], [65, true], [62.5, false], [70, true]])
    expect(series(entries, 'weight', '2026-01-09').map(p => [p.y, p.mark])).toEqual([[62.5, false], [70, true]])
    expect(series(entries, 'volume')[0].y).toBe(480)
    // 12 повторов — вне формулы Эпли, точка пропускается
    expect(series(entries, 'e1rm')).toHaveLength(3)
  })

  it('частые упражнения периода с лучшим подходом', () => {
    const list = [workout('a', '2026-01-01', [item([done(60, 8), done(65, 5)]), item([done(100, 5)], 'Приседания со штангой')]),
      workout('b', '2026-01-05', [item([done(65, 7), done(20, 10, {kind: 'warmup'})]), item([{done: true, seconds: 60}], 'Планка')]),
      workout('c', '2025-11-01', [item([done(300, 1)], 'Приседания со штангой')])]
    const top = topExercises(historyIndex(list), '2026-01-01', '2026-01-31')
    expect(top.map(t => [t.name, t.times])).toEqual([['Жим штанги лёжа', 2], ['Приседания со штангой', 1]])
    expect(top[0].best).toMatchObject({weight: 65, reps: 7})
    expect(top[1].best).toMatchObject({weight: 100})
  })

  it('кардио: темп и скорость только по подходам с дистанцией, пульс взвешен по времени', () => {
    const run = 'Беговая дорожка'
    const list = [workout('a', '2026-01-01', [item([{done: true, seconds: 1800, distance: 5, pulse: 150}, {done: true, seconds: 600, pulse: 120}], run, '')]),
      workout('b', '2026-01-03', [item([{done: true, seconds: 1800, distance: 6}], run, '')])]
    const [row] = cardioSummary(historyIndex(list), '2026-01-01', '2026-01-31')
    expect(row).toMatchObject({sessions: 2, seconds: 4200, distance: 11, pulse: 143})
    expect(row.pace).toBeCloseTo(60 / 11, 5)
    expect(row.speed).toBeCloseTo(11, 5)
    expect(cardioSummary(historyIndex(list), '2026-02-01', '2026-02-28')).toEqual([])
  })

  it('собственный вес: сумма и лучший подход по повторам', () => {
    const list = [workout('a', '2026-01-01', [item([done(0, 10), done(0, 8), done(0, 12, {kind: 'warmup'})], 'Подтягивания'), item([done(60, 8)])])]
    expect(bodyweightSummary(historyIndex(list), '2026-01-01', '2026-01-31')).toEqual([
      {exerciseId: identity('Подтягивания'), name: 'Подтягивания', sessions: 1, sets: 2, reps: 18, best: 10}])
  })

  it('тепловая карта: недели с понедельника, будущие дни помечены', () => {
    const heat = heatmap([workout('a', '2026-03-11', [item(Array.from({length: 12}, () => done(60, 8)))]), workout('b', '2026-03-02', [item([done(60, 8)])])], 2, '2026-03-11')
    expect(heat).toHaveLength(14)
    expect(heat[0]).toMatchObject({date: '2026-03-02', level: 1, future: false})
    expect(heat.find(d => d.date === '2026-03-11')).toMatchObject({sets: 12, level: 2})
    expect(heat[13]).toMatchObject({date: '2026-03-15', future: true})
  })
})
