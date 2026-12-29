// Экспорт в CSV для Excel и других приложений: разделитель «;», десятичная запятая, UTF-8 с BOM.
import type {Body, SetKind, Workout} from './types'

const BOM = '\uFEFF'
const KIND: Record<SetKind, string> = {work: 'рабочий', warmup: 'разминка', drop: 'дроп-сет', failure: 'до отказа'}

const number = (value: number | undefined) => (value == null || !Number.isFinite(value) ? '' : String(value).replace('.', ','))
/** Текст: экранирование кавычек и защита от формул (Excel выполняет ячейки, начинающиеся с «=», «+», «-», «@»). */
function cell(value: string | undefined) {
  let text = value ?? ''
  if (/^[=+\-@\t\r]/.test(text)) text = "'" + text
  return /[";\r\n]/.test(text) ? '"' + text.replace(/"/g, '""') + '"' : text
}
const day = (date: string) => date.split('-').reverse().join('.')
const table = (rows: string[][]) => BOM + rows.map(row => row.join(';')).join('\r\n') + '\r\n'

/** Одна строка на выполненный подход завершённых тренировок, от старых к новым. */
export function workoutsCsv(workouts: Workout[]): string {
  const rows = [['Дата', 'Тренировка', 'Упражнение', 'Подход', 'Тип', 'Вес, кг', 'Повторы', 'RIR', 'Время, с', 'Дистанция']]
  const sorted = workouts.filter(w => w.finished && !w.trashedAt)
    .sort((a, b) => a.date.localeCompare(b.date) || (a.startedAt || 0) - (b.startedAt || 0))
  for (const workout of sorted) for (const item of workout.items) {
    let index = 0
    for (const set of item.sets) {
      if (!set.done) continue
      rows.push([day(workout.date), cell(workout.name), cell(item.name), String(++index), KIND[set.kind || 'work'],
        number(set.weight), number(set.reps), number(set.rir), number(set.seconds), number(set.distance)])
    }
  }
  return table(rows)
}

export function bodyCsv(list: Body[]): string {
  const rows = [['Дата', 'Вес, кг', 'Грудь, см', 'Талия, см', 'Бёдра, см', 'Бицепс, см', 'Бедро, см', 'Икра, см']]
  for (const entry of [...list].sort((a, b) => a.date.localeCompare(b.date)))
    rows.push([day(entry.date), number(entry.weight), number(entry.chest), number(entry.waist), number(entry.hips),
      number(entry.arm), number(entry.thigh), number(entry.calf)])
  return table(rows)
}
