import {describe, expect, it} from 'vitest'
import {buildBackup, canonical, parseV4, planImport, preview, readBackup, type Item} from './backup'
import {bodyCsv, workoutsCsv} from './csv'
import {deviceName} from './device'
import {setPersonal} from './exerciseDatabase'
import type {Kind, Workout} from './types'

const MEDIA = '3f2b8c1e-5a4d-4c6b-9e7f-0a1b2c3d4e5f'
const workout: Workout = {date: '2026-12-01', name: 'Жим; "тяжёлый"', finished: true, planId: 'p1', dayId: 'd1', startedAt: 1000, endedAt: 4000, items: [
  {id: 'i1', exerciseId: 'bench', name: 'Жим штанги лёжа', reps: '6–8', superset: 'A', sets: [
    {done: true, kind: 'warmup', weight: 40, reps: 10}, {done: true, weight: 62.5, reps: 8, rir: 2, at: 1700000000000}, {done: false}]},
  {id: 'i2', exerciseId: 'plank', name: 'Планка', reps: '', mode: 'time', sets: [{done: true, seconds: 90}, {done: true, distance: 1.5, incline: -2}]}]}
const records: Item[] = [
  {kind: 'workout', id: 'w1', data: workout},
  {kind: 'plan', id: 'p1', data: {name: 'Верх/низ', revision: 2, days: [{id: 'd1', name: 'Верх', weekday: 1, items: [
    {id: 'i1', exerciseId: 'bench', name: 'Жим штанги лёжа', sets: 3, reps: '6–8', rest: 120, superset: 'A'}]}]}},
  {kind: 'exercise', id: 'personal-1', data: {name: 'Тяга в хаммере', primary: 'Спина', secondary: ['Бицепс'], equipment: 'machine', mode: 'strength'}},
  {kind: 'body', id: '2026-12-01', data: {date: '2026-12-01', weight: 82.4, waist: 84}},
  {kind: 'photo', id: 'ph1', data: {date: '2026-12-01', mediaId: MEDIA, note: 'спереди'}},
  {kind: 'day', id: '2026-12-01', data: {date: '2026-12-01', water: 750, check: [4, 3, 0, 5, 4], food: [{id: 'f1', name: 'Творог', meal: 'Завтрак', k: 180, p: 32, f: 4, c: 6}]}},
  {kind: 'pref', id: 'training', data: {rest: 120, goal: 4, activePlan: 'p1', mode: 'cycle', cycle: 'Объём 100%\nРазгрузка 60%', start: '2026-11-30'}},
  {kind: 'pref', id: 'gyms', data: {current: 1, list: [
    {name: 'Дом', bar: 10, plates: [5, 2.5], equipment: ['dumbbell'], excluded: 'жим ногами', step: 2, max: 24, machines: {}},
    {name: 'Зал', bar: 20, plates: [20, 10, 5], equipment: [], excluded: '', step: 1, max: 50, machines: {}}]}},
  {kind: 'pref', id: 'nutrition', data: {k: 2400, p: 160, water: 2500}},
]
const empty = () => undefined
const storeOf = (items: Item[]) => {
  const map = new Map(items.map(item => [item.kind + '|' + item.id, item.data]))
  return (kind: Kind, id: string) => map.get(kind + '|' + id)
}
const file = (items = records, photos?: {mediaId: string; data: string}[]) =>
  JSON.stringify(buildBackup(items, {version: '30.0.0', account: 'me@example.com', created: '2026-12-29T10:00:00.000Z'}, photos))

describe('резервная копия формата 4', () => {
  it('экспорт → импорт в пустой дневник даёт те же записи, ничего не теряя', () => {
    const parsed = readBackup(file())
    expect(parsed.format).toBe('Gym Next')
    const plan = planImport(parsed.records, empty, 'add')
    expect(plan.write).toEqual(records)
    expect(plan.added).toBe(records.length)
    // Замеры, питание, настройки, свои упражнения и залы — на месте.
    for (const kind of ['body', 'day', 'exercise', 'pref', 'photo', 'plan', 'workout'] as const)
      expect(plan.write.filter(r => r.kind === kind)).toEqual(records.filter(r => r.kind === kind))
    expect(plan.write.find(r => r.id === 'gyms')!.data).toEqual(records.find(r => r.id === 'gyms')!.data)
    // Повторный импорт той же копии ничего не меняет.
    expect(planImport(parsed.records, storeOf(plan.write), 'add').write).toEqual([])
    expect(planImport(parsed.records, storeOf(plan.write), 'replace').write).toEqual([])
  })
  it('в файл попадают только живые записи и служебные поля', () => {
    const backup = buildBackup([...records, {kind: 'body', id: '2026-12-02', data: null}], {version: '30.0.0', account: 'me@example.com'})
    expect(backup.format).toBe('gym-next-v4')
    expect(backup.records).toHaveLength(records.length)
    expect(Number.isFinite(Date.parse(backup.created))).toBe(true)
    expect(backup.photos).toBeUndefined()
  })
  it('фото внутри копии проходят проверку', () => {
    const data = 'data:image/jpeg;base64,/9j/4AAQ'
    expect(readBackup(file(records, [{mediaId: MEDIA, data}])).media).toEqual([{mediaId: MEDIA, data}])
    expect(() => readBackup(file(records, [{mediaId: MEDIA, data: 'data:text/html;base64,PHNjcmlwdD4='}]))).toThrow(/Фото 1/)
    expect(() => readBackup(file(records, [{mediaId: 'x', data}]))).toThrow(/Фото 1/)
  })
  it('«Добавить недостающее» не трогает существующие записи', () => {
    const mine: Item[] = [
      {kind: 'workout', id: 'w1', data: {...workout, note: 'моя правка'}},
      {kind: 'pref', id: 'training', data: {rest: 90, signal: false}},
      {kind: 'body', id: '2026-12-01', data: {date: '2026-12-01', weight: 80, chest: 104}},
    ]
    const plan = planImport(readBackup(file()).records, storeOf(mine), 'add')
    expect(plan.replaced).toEqual([])
    expect(plan.write.find(r => r.id === 'w1')).toBeUndefined()
    expect(plan.added).toBe(records.length - 3)
    // Настройки и замер дополнены отсутствующими полями, свои значения сохранены.
    expect(plan.write.find(r => r.id === 'training')!.data).toEqual({rest: 90, signal: false, goal: 4, activePlan: 'p1', mode: 'cycle', cycle: 'Объём 100%\nРазгрузка 60%', start: '2026-11-30'})
    expect(plan.write.find(r => r.kind === 'body')!.data).toEqual({date: '2026-12-01', weight: 80, chest: 104, waist: 84})
    expect(plan.filled).toBe(2)
    expect(plan.kept).toBe(1)
  })
  it('«Заменить совпадающие» перезаписывает отличающиеся и отдаёт прежние версии для копии', () => {
    const mine: Item[] = [{kind: 'workout', id: 'w1', data: {...workout, note: 'моя правка'}}, {kind: 'body', id: '2026-12-01', data: records[3].data}]
    const plan = planImport(readBackup(file()).records, storeOf(mine), 'replace')
    expect(plan.replaced).toEqual([mine[0]])
    expect(plan.write.find(r => r.id === 'w1')!.data).toEqual(workout)
    expect(plan.overwritten).toBe(1)
    expect(plan.kept).toBe(1)
    expect(plan.added).toBe(records.length - 2)
    // Копия до импорта сама читается как обычная копия.
    expect(readBackup(file(plan.replaced)).records).toEqual([mine[0]])
  })
  it('предпросмотр считает новые, совпадающие и отличающиеся записи по типам', () => {
    const mine: Item[] = [{kind: 'workout', id: 'w1', data: {...workout, note: 'x'}}, {kind: 'plan', id: 'p1', data: records[1].data}]
    const result = preview(readBackup(file()).records, storeOf(mine))
    expect(result).toMatchObject({total: records.length, fresh: records.length - 2, same: 1, different: 1})
    expect(result.kinds.find(k => k.kind === 'pref')).toMatchObject({label: 'Настройки', total: 3, fresh: 3})
    expect(result.kinds.find(k => k.kind === 'workout')).toMatchObject({different: 1, fresh: 0})
  })
  it('порядок полей не считается отличием', () => {
    expect(canonical({b: 1, a: [{d: 1, c: 2}]})).toBe(canonical({a: [{c: 2, d: 1}], b: 1}))
    const reordered = {waist: 84, weight: 82.4, date: '2026-12-01'}
    expect(preview([{kind: 'body', id: '2026-12-01', data: reordered}], storeOf(records)).same).toBe(1)
  })
  it('повреждённые и чужие файлы отклоняются целиком с понятным сообщением', () => {
    expect(() => readBackup('не json')).toThrow(/не удалось прочитать JSON/)
    expect(() => readBackup('{"hello":1}')).toThrow(/не файл резервной копии/)
    expect(() => readBackup('[]')).toThrow(/не файл резервной копии/)
    expect(() => readBackup('{"format":"gym-next-v4"}')).toThrow(/нет списка записей/)
    const broken = (item: unknown) => () => parseV4({format: 'gym-next-v4', records: [records[0], item]})
    expect(broken({kind: 'workout', id: 'w2', data: {...workout, date: '2026-13-40'}})).toThrow(/Запись 2 \(тренировки\): некорректная дата\. Ничего не импортировано/)
    expect(broken({kind: 'virus', id: 'x', data: {}})).toThrow(/неизвестный тип записи/)
    expect(broken({kind: 'body', id: '../etc', data: {date: '2026-12-01'}})).toThrow(/некорректный идентификатор/)
    expect(broken({kind: 'body', id: '2026-12-02', data: {date: '2026-12-01'}})).toThrow(/не совпадает/)
    expect(broken({kind: 'body', id: '2026-12-01', data: {date: '2026-12-01', weight: '82,4'}})).toThrow(/«weight» должно быть числом/)
    expect(broken({kind: 'workout', id: 'w1', data: workout})).toThrow(/встречается дважды/)
    expect(broken({kind: 'workout', id: 'w2', data: {...workout, items: [{...workout.items[0], sets: [{weight: 50}]}]}})).toThrow(/подход 1/)
    expect(broken({kind: 'plan', id: 'p2', data: {name: 'X', days: [{id: 'd', name: 'D', items: [{id: 'i', exerciseId: 'e', name: 'E', sets: 0}]}]}})).toThrow(/число подходов/)
    expect(broken({kind: 'photo', id: 'ph', data: {date: '2026-12-01', mediaId: 'nope'}})).toThrow(/ссылка на файл фото/)
    expect(broken({kind: 'day', id: '2026-12-01', data: null})).toThrow(/нет данных/)
    expect(() => readBackup('{"format":"gym-next-v4","records":[{"kind":"pref","id":"training","data":{"__proto__":{"x":1}}}]}')).toThrow(/недопустимое поле/)
  })
  it('старые форматы читаются через тот же вход, план активной программы приходит настройкой', () => {
    const legacy = {version: 3, active: 'base', rest: 100, plans: [{id: 'base', name: 'Моя', days: [{id: 'a', name: 'День', ex: [{name: 'Жим штанги лёжа', sets: 3, reps: '8'}]}]}],
      sessions: {'2026-12-01|base|a': {date: '2026-12-01', finished: true, name: 'День', ex: [{name: 'Жим штанги лёжа', rows: [{w: '62,5', r: '8', done: true}]}]}},
      body: [{date: '2026-12-01', w: '82,4'}], measurements: [{date: '2026-12-01', waist: '84'}], food: [{date: '2026-12-01', name: 'Творог', k: '180'}],
      water: {'2026-12-01': 500}, nutritionGoals: {k: 2400}, profile: {name: 'Дима'},
      training: {goal: 4, gyms: [{name: 'Зал', bar: 20, plates: [20, 10]}], custom: [{id: 'c1', name: 'Своё', primary: 'Спина'}]},
      progressPhotos: [{id: 'old', date: '2026-12-01', data: 'data:image/jpeg;base64,/9j/4AAQ'}]}
    const parsed = readBackup(JSON.stringify({format: 'gym-full-v1', state: legacy, photos: []}))
    expect(parsed.format).toBe('Gym 29 (полная копия)')
    expect(parsed.legacyPhotos).toHaveLength(1)
    const plan = planImport(parsed.records, empty, 'add')
    const kinds = new Set(plan.write.map(r => r.kind))
    for (const kind of ['workout', 'plan', 'exercise', 'body', 'day', 'pref']) expect(kinds.has(kind as Kind)).toBe(true)
    expect(plan.write.find(r => r.kind === 'pref' && r.id === 'training')!.data).toMatchObject({activePlan: 'base', goal: 4, rest: 100})
    expect(plan.write.find(r => r.kind === 'pref' && r.id === 'gyms')).toBeDefined()
    expect(plan.write.find(r => r.kind === 'body')!.data).toEqual({date: '2026-12-01', weight: 82.4, waist: 84})
    // Записи старого формата проходят строгую проверку формата 4: импортированное можно снова выгрузить и прочитать.
    expect(readBackup(file(plan.write)).records).toEqual(plan.write)
    expect(() => readBackup(JSON.stringify({...legacy, sessions: {x: {date: 'вчера', finished: true, ex: []}}}))).toThrow(/Ничего не импортировано/)
  })
  it('своё упражнение из старой копии связано с подходами и программой, повторный разбор даёт то же самое', () => {
    const legacy = {version: 3, active: 'base', body: [],
      plans: [{id: 'base', name: 'Моя', days: [{id: 'a', name: 'День', ex: [{name: 'Тяга в хаммере', sets: 3, reps: '8'}, {name: 'Жим штанги лёжа', sets: 3, reps: '8'}]}]}],
      sessions: {'2026-12-01|base|a': {date: '2026-12-01', finished: true, name: 'День', ex: [{name: ' тяга в Хаммере', rows: [{w: '50', r: '8', done: true}]}, {name: 'Жим штанги лёжа', rows: [{w: '60', r: '8', done: true}]}]}},
      training: {custom: [{id: 'personal-7', name: 'Тяга в хаммере', primary: 'Спина'}]}}
    const first = readBackup(JSON.stringify(legacy)).records
    const session = first.find(r => r.kind === 'workout')!.data as Workout
    expect(session.items[0].exerciseId).toBe('personal-7')
    expect(session.items[1].exerciseId).not.toBe('personal-7')
    expect((first.find(r => r.kind === 'plan')!.data as {days: {items: {exerciseId: string}[]}[]}).days[0].items[0].exerciseId).toBe('personal-7')
    // После импорта своё упражнение уже в каталоге устройства — разбор того же файла не должен измениться.
    setPersonal([{id: 'personal-7', name: 'Тяга в хаммере', primary: 'Спина', secondary: [], equipment: 'machine', mode: 'strength'} as Parameters<typeof setPersonal>[0][number]])
    try { expect(readBackup(JSON.stringify(legacy)).records).toEqual(first) } finally { setPersonal([]) }
  })
})

describe('CSV', () => {
  it('строка на выполненный подход: точка с запятой, десятичная запятая, BOM', () => {
    const csv = workoutsCsv([workout, {...workout, finished: false}, {...workout, trashedAt: 5}])
    expect(csv.charCodeAt(0)).toBe(0xFEFF)
    const lines = csv.slice(1).trimEnd().split('\r\n')
    expect(lines[0]).toBe('Дата;Тренировка;Упражнение;Подход;Тип;Вес, кг;Повторы;RIR;Время, с;Дистанция')
    expect(lines).toHaveLength(5)
    expect(lines[1]).toBe('01.12.2026;"Жим; ""тяжёлый""";Жим штанги лёжа;1;разминка;40;10;;;')
    expect(lines[2]).toBe('01.12.2026;"Жим; ""тяжёлый""";Жим штанги лёжа;2;рабочий;62,5;8;2;;')
    expect(lines[4]).toBe('01.12.2026;"Жим; ""тяжёлый""";Планка;2;рабочий;;;;;1,5')
  })
  it('названия, похожие на формулы, не выполняются в Excel', () => {
    const csv = workoutsCsv([{...workout, name: '=HYPERLINK("x")', items: [workout.items[1]]}])
    expect(csv).toContain(`"'=HYPERLINK(""x"")"`)
  })
  it('замеры по датам', () => {
    const csv = bodyCsv([{date: '2026-12-08', weight: 82}, {date: '2026-12-01', weight: 82.4, waist: 84}])
    expect(csv.slice(1).trimEnd().split('\r\n')).toEqual([
      'Дата;Вес, кг;Грудь, см;Талия, см;Бёдра, см;Бицепс, см;Бедро, см;Икра, см', '01.12.2026;82,4;;84;;;;', '08.12.2026;82;;;;;;'])
  })
})

describe('название устройства', () => {
  it('разбирает браузер и систему', () => {
    expect(deviceName('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1')).toBe('Safari · iPhone')
    expect(deviceName('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0')).toBe('Edge · Windows')
    expect(deviceName('Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36')).toBe('Chrome · Android')
    expect(deviceName('')).toBe('Неизвестное устройство')
    expect(deviceName(null)).toBe('Неизвестное устройство')
  })
})
