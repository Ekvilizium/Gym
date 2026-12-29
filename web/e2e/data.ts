// Синтетический дневник для тестов и скриншотов: программа на три дня и 12 недель тренировок.
import type {FakeServer} from './server'

export const NOW = new Date('2026-12-29T18:30:00+02:00').getTime()
export const day = (back: number) => new Date(Date.UTC(2026, 11, 29) - back * 864e5).toISOString().slice(0, 10)
const names = {
  bench: ['Barbell_Bench_Press_-_Medium_Grip', 'Жим штанги лёжа'], incline: ['Incline_Dumbbell_Press', 'Жим гантелей на наклонной скамье'],
  lat: ['Close-Grip_Front_Lat_Pulldown', 'Тяга верхнего блока узким хватом'], push: ['Triceps_Pushdown', 'Разгибание рук на блоке'],
  squat: ['Barbell_Squat', 'Приседания'], press: ['Leg_Press', 'Жим ногами'], curl: ['Seated_Leg_Curl', 'Сгибание ног сидя'],
  row: ['Seated_Cable_Rows', 'Горизонтальная тяга блока'], bicep: ['Dumbbell_Bicep_Curl', 'Сгибания рук с гантелями'], raise: ['Side_Lateral_Raise', 'Махи гантелями в стороны'],
} as const
type Line = [keyof typeof names, number, string, number]
export const DAYS: {id: string; name: string; focus: string; weekday: number; list: Line[]}[] = [
  {id: 'd0', name: 'Верх A', focus: 'Грудь и спина', weekday: 2, list: [['bench', 4, '6–8', 80], ['incline', 3, '8–12', 28], ['lat', 4, '8–12', 65], ['push', 3, '10–15', 30]]},
  {id: 'd1', name: 'Ноги', focus: 'Квадрицепс и бицепс бедра', weekday: 4, list: [['squat', 4, '5–8', 100], ['press', 3, '8–12', 180], ['curl', 3, '10–15', 45]]},
  {id: 'd2', name: 'Верх B', focus: 'Спина и плечи', weekday: 6, list: [['row', 4, '8–12', 60], ['raise', 3, '12–15', 10], ['bicep', 3, '8–12', 14]]},
]
const item = ([key, sets, reps]: Line, i: number, dayId: string) => ({id: dayId + 'e' + i, exerciseId: names[key][0], name: names[key][1], sets, reps})
export const PLAN = {name: 'Верх / Ноги / Верх', days: DAYS.map(d => ({id: d.id, name: d.name, focus: d.focus, weekday: d.weekday, items: d.list.map((line, i) => item(line, i, d.id))}))}

/** Только программа — «новый пользователь, который выбрал программу». */
export function seedPlan(server: FakeServer, account: string) {
  server.put(account, 'plan', 'base', PLAN)
  server.put(account, 'pref', 'training', {activePlan: 'base', rest: 90, goal: 3})
}
/** Полный дневник: 36 тренировок, замеры, питание. */
export function seedDiary(server: FakeServer, account: string, weeks = 12) {
  seedPlan(server, account)
  server.put(account, 'pref', 'profile', {name: 'Алекс', height: 181, goal: 'Жим 100 кг'})
  server.put(account, 'pref', 'nutrition', {k: 2600, p: 160, f: 80, c: 300, water: 2500})
  for (let week = 0; week < weeks; week++) DAYS.forEach((d, index) => {
    const date = day(week * 7 + [7, 5, 3][index]), grow = (weeks - 1 - week) * 0.011, start = Date.parse(date) + 18 * 36e5
    server.put(account, 'workout', `w${week}-${index}`, {date, name: d.name, finished: true, planId: 'base', dayId: d.id, startedAt: start, endedAt: start + (54 + index * 6) * 6e4,
      items: d.list.map((line, i) => {
        const {sets, ...rest} = item(line, i, d.id), weight = Math.round(line[3] * (1 + grow) / 2.5) * 2.5
        return {...rest, sets: Array.from({length: sets}, (_, s) => ({done: true, weight, reps: Number(line[2].split('–')[1]) - (s > 1 ? 1 : 0) - (week % 3 === 0 ? 1 : 0), rir: s > 2 ? 1 : 2}))}
      })})
  })
  for (let i = 0; i < 12; i++) server.put(account, 'body', day(80 - i * 7), {date: day(80 - i * 7), weight: Math.round((84 - i * 0.35) * 10) / 10, waist: Math.round((88 - i * 0.3) * 10) / 10, chest: 104 + i * 0.2})
  server.put(account, 'day', day(0), {date: day(0), water: 1250, food: [{id: 'f1', name: 'Овсянка с бананом', meal: 'Завтрак', k: 420, p: 14, f: 8, c: 72}, {id: 'f2', name: 'Курица с рисом', meal: 'Обед', k: 640, p: 48, f: 12, c: 80}]})
}
