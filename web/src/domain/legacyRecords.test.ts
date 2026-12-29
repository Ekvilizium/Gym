import {describe, expect, it} from 'vitest'
import {importLegacyRecords, projectJournal} from './legacyRecords'

const settings = {active: 'base', rest: 90, plans: [{id: 'base', name: 'Программа', days: [{id: 'd0', name: 'Верх', ex: [{name: 'Жим штанги лёжа', sets: 3, reps: '8'}]}]}]}
const session = (date: string) => ({date, plan: 'base', day: 'd0', name: 'Верх', finished: true, ex: [{name: 'Жим штанги лёжа', sets: 1, reps: '8', rows: [{w: 80, r: 8, done: true}]}]})

describe('перенос записей версии 29', () => {
  it('нечего переносить — undefined', () => {
    expect(importLegacyRecords([])).toBeUndefined()
    expect(importLegacyRecords([{key: '2026-01-01|base|d0', value: null}])).toBeUndefined()
  })
  it('собирает дневник из настроек и тренировок', () => {
    const result = importLegacyRecords([{key: '@settings', value: settings}, {key: '2026-12-11|base|d0', value: session('2026-12-11')}])!
    expect(result.records.filter(r => r.kind === 'plan')).toHaveLength(1)
    const workouts = result.records.filter(r => r.kind === 'workout')
    expect(workouts).toHaveLength(1)
    expect((workouts[0].data as {items: {sets: {weight?: number}[]}[]}).items[0].sets[0].weight).toBe(80)
    expect(result.activePlan).toBe('base')
  })
  it('своё упражнение: подходы и программа ссылаются на его запись', () => {
    const own = {...settings, training: {custom: [{id: 'mine1', name: 'Тяга к подбородку на резине', primary: 'Плечи', mode: 'strength'}]},
      plans: [{id: 'base', name: 'Программа', days: [{id: 'd0', name: 'Верх', ex: [{name: 'Тяга к подбородку на резине', sets: 3, reps: '12'}]}]}]}
    const done = {date: '2026-12-11', plan: 'base', day: 'd0', name: 'Верх', finished: true, ex: [{name: 'Тяга к подбородку на резине', sets: 1, reps: '12', rows: [{w: 10, r: 12, done: true}]}]}
    const result = importLegacyRecords([{key: '@settings', value: own}, {key: '2026-12-11|base|d0', value: done}])!
    const exercise = result.records.find(r => r.kind === 'exercise')!
    const workout = result.records.find(r => r.kind === 'workout')!.data as {items: {exerciseId: string}[]}
    const plan = result.records.find(r => r.kind === 'plan')!.data as {days: {items: {exerciseId: string}[]}[]}
    expect(workout.items[0].exerciseId).toBe(exercise.id)
    expect(plan.days[0].items[0].exerciseId).toBe(exercise.id)
  })
  it('тренировки без настроек тоже переносятся', () => {
    const result = importLegacyRecords([{key: '2026-12-11|base|d0', value: session('2026-12-11')}])!
    expect(result.records.filter(r => r.kind === 'workout')).toHaveLength(1)
  })
  it('идентификаторы детерминированы: повторный перенос не создаёт дубликатов', () => {
    const entries = [{key: '@settings', value: settings}, {key: '2026-12-11|base|d0', value: session('2026-12-11')}]
    expect(importLegacyRecords(entries)!.records.map(r => r.kind + '/' + r.id)).toEqual(importLegacyRecords(entries)!.records.map(r => r.kind + '/' + r.id))
  })
  it('журнал: неотправленные правки накладываются на базу, удаления учитываются', () => {
    const journal = {generation: 3, base: {'@settings': {revision: 1, value: settings}, '2026-12-01|base|d0': {revision: 1, value: session('2026-12-01')}, '2026-12-03|base|d0': {revision: 1, value: session('2026-12-03')}},
      pending: [{id: 'p1', records: [{key: '2026-12-03|base|d0', revision: 1, value: null}, {key: '2026-12-05|base|d0', revision: 0, value: session('2026-12-05')}]}]}
    const result = importLegacyRecords(projectJournal(journal))!
    expect(result.records.filter(r => r.kind === 'workout').map(r => (r.data as {date: string}).date).sort()).toEqual(['2026-12-01', '2026-12-05'])
  })
  it('повреждённый журнал не роняет перенос', () => {
    expect(projectJournal(null)).toEqual([])
    expect(projectJournal({base: 5})).toEqual([])
  })
})
