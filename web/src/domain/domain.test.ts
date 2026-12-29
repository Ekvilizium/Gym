import {describe, expect, it} from 'vitest'
import {allExercises, database, identity, lookup, matchesExercise, normalize, setPersonal} from './exerciseDatabase'
import {defaults, modeOf} from './exerciseMode'
import {bests, epley, exerciseHistory, muscleLoad, recordsIn, suggest, totals, trend, volume, weekStart, weekly, type Finished} from './metrics'
import {advice, alternatives, baseGym, chooseDay, estimateMinutes, newItem, nextStep, phase, plateLoad, prepare, replaceItem, sequence, shorten} from './planning'
import {fromV3, parseBackup, workoutFromV3} from './legacy'
import type {Plan, PlanItem, SetEntry, WorkoutItem} from './types'

const bench: PlanItem = {id: 'bench', exerciseId: identity('Жим штанги лёжа'), name: 'Жим штанги лёжа', sets: 3, reps: '8–12'}
const plan: Plan & {id: string} = {id: 'p', name: 'Верх', days: [
  {id: 'a', name: 'Жим', weekday: 2, items: [bench]}, {id: 'b', name: 'Спина', weekday: 4, items: [bench]}]}
const done = (weight: number, reps: number, extra: Partial<SetEntry> = {}): SetEntry => ({done: true, weight, reps, ...extra})
const item = (sets: SetEntry[], name = bench.name, reps = '6–8'): WorkoutItem => ({id: 'i', exerciseId: identity(name), name, reps, sets})
const workout = (id: string, date: string, items: WorkoutItem[], extra: Partial<Finished> = {}): Finished =>
  ({id, date, name: 'Жим', finished: true, planId: 'p', dayId: 'a', startedAt: 0, endedAt: 3600000, items, ...extra})

describe('каталог', () => {
  it('1081 упражнение с уникальными id и русскими названиями', () => {
    expect(database).toHaveLength(1081)
    expect(new Set(database.map(e => e.id)).size).toBe(1081)
    expect(new Set(database.map(e => normalize(e.name))).size).toBe(1081)
    for (const x of database) expect(lookup(x.name)?.id).toBe(x.id)
  })
  it('ищет по-русски, по-английски, по сленгу и с окончаниями', () => {
    expect(matchesExercise('Жим штанги лёжа', 'bench press')).toBe(true)
    expect(matchesExercise('Жим штанги лёжа', 'жим лежа')).toBe(true)
    expect(matchesExercise('Жим штанги лёжа', 'штангой')).toBe(true)
    expect(matchesExercise('Тяга верхнего блока', 'lat pulldown')).toBe(true)
    expect(matchesExercise('Жим штанги лёжа', 'присед')).toBe(false)
  })
  it('свои упражнения участвуют в поиске и получают стабильный идентификатор', () => {
    setPersonal([{id: 'personal-1', name: 'Тяга в хаммере узким хватом', primary: 'Спина', secondary: ['Бицепс'], equipment: 'machine', mode: 'strength'}])
    expect(identity('Тяга в хаммере узким хватом')).toBe('personal-1')
    expect(allExercises()[0].id).toBe('personal-1')
    setPersonal([])
    expect(identity('Тяга в хаммере узким хватом')).toBe('custom:тяга в хаммере узким хватом')
  })
  it('определяет режим записи', () => {
    expect(modeOf({name: 'Планка', reps: ''})).toBe('time')
    expect(defaults('Беговая дорожка').sets).toBe(1)
    expect(modeOf({name: 'Жим штанги лёжа', reps: ''})).toBe('strength')
  })
})

describe('расчёты', () => {
  it('тоннаж: только выполненные подходы, без разминки и гравитрона', () => {
    expect(volume({items: [item([done(70, 8), {done: false, weight: 100, reps: 10}, done(20, 10, {kind: 'warmup'}), done(60, 10, {kind: 'drop'})])]})).toBe(1160)
    expect(volume({items: [item([done(40, 8)], 'Подтягивания в гравитроне')]})).toBe(0)
  })
  it('Эпли считается только для 1–10 повторов', () => {
    expect(epley(100, 1)).toBe(100)
    expect(epley(100, 6)).toBeCloseTo(120)
    expect(epley(100, 12)).toBe(0)
    expect(epley(0, 5)).toBe(0)
  })
  it('подсказка веса: прибавляет на верхней границе, держит при RIR 0, игнорирует разминку', () => {
    expect(suggest(item([done(70, 8)]))).toEqual({weight: 72.5, increase: true})
    expect(suggest(item([done(70, 6)]))?.weight).toBe(70)
    expect(suggest(item([done(70, 8, {rir: 0})]))?.weight).toBe(70)
    expect(suggest(item([done(20, 10, {kind: 'warmup'}), done(70, 8)]))?.weight).toBe(72.5)
    expect(suggest(item([done(70, 8), done(75, 8)]))).toBeNull()
    expect(suggest(item([{done: false, weight: 70, reps: 8}]))).toBeNull()
    expect(suggest(item([done(70, 8)]), 0)).toBeNull()
    expect(suggest(item([done(40, 8)], 'Подтягивания в гравитроне'))).toBeNull()
  })
  const history = [
    workout('w1', '2026-12-01', [item([done(80, 8), done(80, 7)])]),
    workout('w2', '2026-12-08', [item([done(82.5, 6)])]),
    workout('w3', '2026-12-15', [item([done(82.5, 8)])]),
    workout('w4', '2026-12-22', [item([done(85, 5), done(20, 12, {kind: 'warmup'})])]),
  ]
  it('история и лучшие результаты', () => {
    expect(exerciseHistory(history, bench.exerciseId).map(x => x.workout.id)).toEqual(['w4', 'w3', 'w2', 'w1'])
    const best = bests(history, bench.exerciseId)
    expect(best.weight).toBe(85)
    expect(best.repsAt.get(82.5)).toBe(8)
    expect(bests(history, bench.exerciseId, {date: '2026-12-08', id: 'w2'}).weight).toBe(80)
  })
  it('рекорды: вес, расчётный максимум, повторы; первое выполнение рекордом не считается', () => {
    expect(recordsIn(history, history[0])).toEqual([])
    expect(recordsIn(history, history[1])[0]).toMatchObject({kind: 'weight', value: 82.5})
    expect(recordsIn(history, history[2])[0]).toMatchObject({kind: 'e1rm', weight: 82.5, reps: 8})
    expect(recordsIn(history, history[3])[0]).toMatchObject({kind: 'weight', value: 85})
    const repeat = workout('w5', '2026-12-29', [item([done(80, 9)])])
    expect(recordsIn([...history, repeat], repeat)[0]).toMatchObject({kind: 'reps', value: 9, weight: 80})
  })
  it('корзина и незавершённые не попадают в статистику', () => {
    const extra = [...history, workout('t', '2026-12-23', [item([done(200, 5)])], {trashedAt: 1}), workout('d', '2026-12-24', [item([done(300, 5)])], {finished: false})]
    expect(bests(extra, bench.exerciseId).weight).toBe(85)
    expect(totals(extra, '2026-12-01', '2026-12-31').workouts).toBe(4)
  })
  it('тренд силы по четырём тренировкам', () => {
    expect(trend(history, bench.exerciseId)).toMatchObject({status: 'steady', change: 1.7})
    expect(trend([...history, workout('w6', '2026-12-29', [item([done(90, 8)])])], bench.exerciseId).status).toBe('up')
    expect(trend(history.slice(0, 2), bench.exerciseId)).toMatchObject({status: 'insufficient', count: 2})
  })
  it('недели начинаются с понедельника', () => {
    expect(weekStart('2026-12-29')).toBe('2026-12-28')
    expect(weekStart('2026-12-27')).toBe('2026-12-21')
    const weeks = weekly(history, 5, '2026-12-29')
    expect(weeks.map(w => w.workouts)).toEqual([1, 1, 1, 1, 0])
    expect(weeks[0].volume).toBe(80 * 15)
  })
  it('нагрузка по мышцам: вторичные получают половину подхода', () => {
    const load = muscleLoad(history, '2026-12-01', '2026-12-31')
    expect(load.direct.get('Грудь')).toBe(5)
    expect(load.indirect.get('Трицепс')).toBe(2.5)
    expect(load.last.get('Грудь')).toBe('2026-12-22')
  })
})

describe('планирование', () => {
  const past = [workout('w', '2026-12-15', prepare([bench]).map(x => ({...x, sets: x.sets.map(() => done(60, 8))})))]
  it('выбирает день по дню недели, по кругу и с учётом пропусков', () => {
    expect(chooseDay(plan, '2026-12-17', past)?.id).toBe('b')
    expect(chooseDay(plan, '2026-12-16', past, {training: {mode: 'cycle'}})?.id).toBe('b')
    expect(chooseDay(plan, '2026-12-22', past, {training: {mode: 'adaptive'}})?.id).toBe('b')
    expect(chooseDay(plan, '2026-12-16', past)).toBeUndefined()
  })
  it('календарь важнее автоматического порядка', () => {
    expect(chooseDay(plan, '2026-12-17', past, {calendar: {planned: {'2026-12-17': [{plan: 'p', day: 'a'}]}}})?.id).toBe('a')
  })
  it('цикл нагрузки меняет число подходов, разминка добавляется сверху', () => {
    const training = {cycle: 'Объём 100%\nРазгрузка 50%', start: '2026-12-01'}
    expect(phase(training, '2026-12-09')).toBe('Разгрузка 50%')
    expect(phase(training, '2026-12-15')).toBe('Объём 100%')
    expect(phase(training, '2026-11-01')).toBe('')
    expect(prepare([{...bench, sets: 4}], 'Разгрузка 50%')[0].sets).toHaveLength(2)
    const warm = prepare([{...bench, warmups: 2}])[0].sets
    expect(warm.map(s => s.kind)).toEqual(['warmup', 'warmup', undefined, undefined, undefined])
  })
  it('сокращение по времени сохраняет обязательные упражнения и суперсеты целиком', () => {
    const pair = [{...bench, superset: 's'}, {...bench, id: 'pair', superset: 's'}]
    const mandatory = {...bench, id: 'core', required: true}
    expect(shorten([...pair, mandatory], 12)).toEqual([mandatory])
    expect(shorten(pair, 5)).toEqual(pair)
    expect(shorten(pair, 0)).toBe(pair)
    expect(estimateMinutes([bench])).toBe(7)
  })
  it('замена упражнения сохраняет выполненные подходы под прежним названием', () => {
    const list = prepare([bench])
    list[0].sets[0] = done(60, 8)
    replaceItem(list, 0, 'Жим гантелей лёжа')
    expect(list[0].sets).toEqual([done(60, 8)])
    expect(list[0].name).toBe(bench.name)
    expect(list[1].sets).toHaveLength(2)
    expect(list[1].exerciseId).not.toBe(bench.exerciseId)
  })
  it('альтернативы: та же группа мышц, без исключённых слов', () => {
    const gym = {...baseGym(), excluded: 'смит'}
    const found = alternatives(bench, ['Жим гантелей лёжа', 'Жим в Смите лёжа', 'Приседания со штангой', bench.name], gym, [])
    expect(found.map(x => x.name)).toEqual(['Жим гантелей лёжа'])
  })
  it('совет по весу учитывает запас повторов и стратегию', () => {
    const last = item([done(70, 8, {rir: 2}), done(70, 8, {rir: 1})])
    expect(advice(last, {}, baseGym())).toEqual({weight: 72.5, increase: true})
    expect(advice(last, {}, baseGym(), {reserve: 2})?.increase).toBe(false)
    expect(advice(last, {}, baseGym(), {strategy: 'reps'})?.increase).toBe(false)
    expect(advice(last, {auto: false}, baseGym())).toBeNull()
    expect(advice(last, {steps: {[last.exerciseId]: 5}}, baseGym())?.weight).toBe(75)
  })
  it('раскладка блинов на сторону', () => {
    expect(plateLoad(100, 20, [25, 20, 15, 10, 5, 2.5, 1.25])).toEqual({plates: [25, 15], rest: 0, possible: true})
    expect(plateLoad(62.5, 20, [20, 10, 5, 2.5, 1.25]).plates).toEqual([20, 1.25])
    expect(plateLoad(61, 20, [20, 10, 5]).possible).toBe(false)
    expect(plateLoad(20, 20, [20]).possible).toBe(true)
  })
  it('суперсеты выполняются по раундам', () => {
    const items = prepare([{...bench, id: 'a', sets: 2, superset: 's'}, {...bench, id: 'b', sets: 2, superset: 's'}, {...bench, id: 'c', sets: 1}])
    expect(sequence(items)).toEqual([[0, 0], [1, 0], [0, 1], [1, 1], [2, 0]])
    items[0].sets[0].done = true
    expect(nextStep(items, [0, 0])).toEqual([1, 0])
    items.forEach(x => x.sets.forEach(s => { s.done = true }))
    expect(nextStep(items)).toBeUndefined()
  })
  it('новое упражнение получает режим и идентификатор из каталога', () => {
    expect(newItem('Планка')).toMatchObject({mode: 'time', seconds: 30})
    expect(newItem('Жим штанги лёжа').exerciseId).toBe(bench.exerciseId)
  })
})

describe('импорт прежних форматов', () => {
  const v3 = {
    version: 3, active: 'base', rest: 120, theme: 'light',
    plans: [{id: 'base', name: 'Моя программа', revision: 2, days: [{id: 'd0', name: 'Вторник', focus: 'Верх', ex: [{id: 'e0', name: 'Жим штанги лёжа', sets: 2, reps: '6–8', rest: 150, svg: '<svg/>'}]}]}],
    sessions: {
      '2026-12-11|base|d0': {date: '2026-12-11', plan: 'base', day: 'd0', name: 'Вторник', finished: true, startedAt: 1, endedAt: 2,
        ex: [{id: 'e0', name: 'Жим штанги лёжа', sets: 2, reps: '6–8', note: 'локти', rows: [{w: '62,5', r: '8', done: true, rir: '2', logged: 5}, {w: '', r: '', done: false, kind: 'warmup'}]}]},
      '2026-12-12|base|run-abc': {date: '2026-12-12', plan: 'base', day: 'run-abc', source: 'd0', name: 'Вторник', finished: false, ex: []},
    },
    body: [{date: '2026-12-11', w: '80'}],
    measurements: [{date: '2026-12-11', waist: '82,5', chest: ''}, {date: '2026-12-12', weight: 79.5}],
    food: [{id: 'f1', date: '2026-12-11', name: 'Творог', meal: 'Завтрак', k: '180', p: 18, f: 5, c: 3}],
    water: {'2026-12-11': 750}, nutritionGoals: {k: '2500'}, profile: {name: 'Тест', height: 180},
    training: {goal: 3, mode: 'cycle', check: {'2026-12-11': [4, 3, 2, 1, 5]}, steps: {x: 5},
      custom: [{id: 'personal-1', name: 'Моё', primary: 'Спина', secondary: [], equipment: 'machine', mode: 'strength'}],
      gyms: [{name: 'Зал', bar: 15, plates: [20, 10], equipment: [], excluded: '', step: 2, max: 40, machines: {}}],
      calendar: {'2026-12-30': [{plan: 'base', day: 'd0'}]},
      versions: [{id: 'base', name: 'Старая', revision: 1, days: []}],
      trash: {'2026-11-01|base|d0': {date: '2026-11-01', name: 'Удалённая', finished: true, ex: []}}},
    progressPhotos: [{id: 'ph', date: '2026-12-11', data: 'data:image/gif;base64,R0lGODlhAQABAAAAACw='}],
  }
  const result = fromV3(structuredClone(v3))
  const of = (kind: string) => result.records.filter(r => r.kind === kind)
  it('ничего не теряет: каждая часть дневника получает запись', () => {
    expect(result.counts).toEqual({plan: 2, workout: 3, body: 2, day: 1, exercise: 1, pref: 6})
    expect(result.photos).toHaveLength(1)
  })
  it('числа из строк с запятой, стабильные идентификаторы упражнений, без служебного svg', () => {
    const w = of('workout').find(r => (r.data as any).date === '2026-12-11')!.data as any
    expect(w.items[0].sets[0]).toEqual({done: true, weight: 62.5, reps: 8, rir: 2, at: 5})
    expect(w.items[0].sets[1]).toEqual({done: false, kind: 'warmup'})
    expect(w.items[0].exerciseId).toBe(identity('Жим штанги лёжа'))
    expect(w.items[0].note).toBe('локти')
    expect(JSON.stringify(result.records)).not.toContain('svg')
  })
  it('тренировка из лаунчера получает исходный день программы', () => {
    const run = of('workout').find(r => (r.data as any).date === '2026-12-12')!.data as any
    expect(run.dayId).toBe('d0'); expect(run.finished).toBe(false)
  })
  it('вес и замеры одной даты объединяются, корзина и версии сохраняются', () => {
    expect(of('body').find(r => r.id === '2026-12-11')!.data).toEqual({date: '2026-12-11', weight: 80, waist: 82.5})
    expect(of('workout').some(r => (r.data as any).trashedAt)).toBe(true)
    expect(of('plan').some(r => (r.data as any).versionOf === 'base')).toBe(true)
    expect(of('day')[0].data).toMatchObject({water: 750, check: [4, 3, 2, 1, 5], food: [{name: 'Творог', k: 180}]})
    expect(of('pref').find(r => r.id === 'training')!.data).toMatchObject({rest: 120, goal: 3, mode: 'cycle', activePlan: 'base'})
  })
  it('повторный импорт даёт те же идентификаторы записей', () => {
    expect(fromV3(structuredClone(v3)).records.map(r => r.kind + r.id)).toEqual(result.records.map(r => r.kind + r.id))
  })
  it('распознаёт обёртку gym-full-v1 и отклоняет чужие и опасные файлы', () => {
    expect(parseBackup(JSON.stringify({format: 'gym-full-v1', state: v3, photos: []})).format).toContain('Gym 29')
    expect(() => parseBackup('{}')).toThrow(/не файл/)
    expect(() => parseBackup('не json')).toThrow(/JSON/)
    expect(() => parseBackup('{"version":3,"plans":[],"sessions":{},"body":[],"__proto__":{"x":1}}')).toThrow()
    expect(() => workoutFromV3('2026-12-11|a|b', {date: '2026-12-11', finished: true, ex: [{name: 'X', rows: [{done: true, w: 'много'}]}]})).toThrow(/Некорректное поле/)
    expect(() => fromV3({...v3, sessions: {k: {date: '2026-13-45', finished: true, ex: []}}})).toThrow()
  })
  it('формат версии 2 с плоскими ключами', () => {
    const v2 = {days: [{name: 'День А', ex: [{name: 'Жим штанги лёжа', reps: '6–8'}]}], '2025-03-01|0': {'0-0-w': '60', '0-0-r': '8', '0-0-done': true}}
    const old = parseBackup(JSON.stringify(v2))
    expect(old.format).toBe('Gym 2')
    expect((old.records.find(r => r.kind === 'workout')!.data as any).items[0].sets[0]).toEqual({done: true, weight: 60, reps: 8})
  })
})

describe('первый день новой программы', () => {
  const plan = {id: 'p', name: 'П', days: [{id: 'a', name: 'A', weekday: 1, items: []}, {id: 'b', name: 'B', weekday: 3, items: []}]}
  it('без истории предлагается сразу, даже не в свой день недели', () => {
    expect(chooseDay(plan, '2026-12-29', [])?.id).toBe('a')            // вторник
  })
  it('в строгом режиме расписание соблюдается', () => {
    expect(chooseDay(plan, '2026-12-29', [], {training: {mode: 'fixed'}})).toBeUndefined()
  })
  it('после первой тренировки действует расписание', () => {
    const done = [{id: 'w', date: '2026-12-28', name: 'A', finished: true, planId: 'p', dayId: 'a', items: []}]
    expect(chooseDay(plan, '2026-12-29', done)).toBeUndefined()
    expect(chooseDay(plan, '2026-12-30', done)?.id).toBe('b')
  })
})
