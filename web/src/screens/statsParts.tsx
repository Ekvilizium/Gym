// Общие части экранов аналитики: мемоизированные индексы истории, подписи, мелкие элементы.
import {useMemo, useState, type ReactNode} from 'react'
import {useWorkouts} from '../data/hooks'
import {historyIndex, recordIndex} from '../domain/analytics'
import {byIdentity} from '../domain/exerciseDatabase'
import {timed} from '../domain/exerciseMode'
import {finishedOnly, type RecordKind} from '../domain/metrics'
import type {SetEntry, SetKind, WorkoutItem} from '../domain/types'
import {fmt, fmtClock} from '../ui/kit'
import './stats.css'

export const RECORD_LABEL: Record<RecordKind, string> = {weight: 'Рекорд веса', e1rm: 'Рекорд силы', reps: 'Рекорд повторов', volume: 'Рекорд объёма'}
export const KIND_SHORT: Record<SetKind, string> = {work: '', warmup: 'разм.', drop: 'дроп', failure: 'отказ'}

/**
 * Производные данные по всей истории. Пересчитываются только при изменении списка тренировок:
 * завершённые тренировки, история по упражнениям и рекорды каждой тренировки — за один проход.
 */
export function useAnalytics() {
  const workouts = useWorkouts()
  const finished = useMemo(() => finishedOnly(workouts), [workouts])
  const index = useMemo(() => historyIndex(finished), [finished])
  const records = useMemo(() => recordIndex(finished), [finished])
  return {workouts, finished, index, records}
}

/** Название упражнения по идентификатору, даже если оно ни разу не выполнялось. */
export const exerciseName = (id: string, fallback?: string) => {
  const raw = fallback || byIdentity(id)?.name || id.replace(/^custom:/, '')
  return raw.charAt(0).toUpperCase() + raw.slice(1)
}
export const openExercise = (id: string) => '/exercise/' + encodeURIComponent(id)

export function setText(item: Pick<WorkoutItem, 'name' | 'mode' | 'reps' | 'seconds'>, set: SetEntry) {
  if (timed(item)) return fmtClock(set.seconds || 0) + (set.distance ? ` · ${fmt(set.distance)} км` : '')
  return set.weight ? `${fmt(set.weight)} × ${set.reps ?? 0}` : `${set.reps ?? 0} повт.`
}
const setNote = (set: SetEntry) => [KIND_SHORT[set.kind || 'work'], set.rir != null ? `RIR ${set.rir}` : ''].filter(Boolean).join(' · ')

/** Подходы одной записи упражнения: значение, тип подхода и запас повторов (RIR). */
export function SetChips({item}: {item: WorkoutItem}) {
  const sets = item.sets.filter(set => set.done)
  return <span className="stats-sets">
    {sets.map((set, i) => {
      const note = setNote(set)
      return <span key={i} className={'stats-set' + (set.kind === 'warmup' ? ' warm' : '')}>
        <b>{setText(item, set)}</b>{note && <small>{note}</small>}
      </span>
    })}
  </span>
}

export function TrendTag({status, change}: {status: 'up' | 'down' | 'steady' | 'insufficient'; change?: number | null}) {
  if (status === 'insufficient') return null
  const text = status === 'up' ? 'рост' : status === 'down' ? 'спад' : 'держится'
  return <span className={'tag' + (status === 'up' ? ' good' : status === 'down' ? ' bad' : '')}
    title={change != null ? `Расчётный максимум за 4 тренировки: ${change > 0 ? '+' : ''}${fmt(change)}%` : undefined}>{text}</span>
}

/** Список с порциями: длинные ленты не рисуются целиком. */
export function More<T>({items, page = 10, children, className = 'list', label = 'Показать ещё'}: {
  items: T[]; page?: number; children: (item: T, index: number) => ReactNode; className?: string; label?: string
}) {
  const [limit, setLimit] = useState(page)
  return <>
    <ul className={className}>{items.slice(0, limit).map(children)}</ul>
    {limit < items.length && <button className="btn quiet wide mt2" onClick={() => setLimit(limit + page * 2)}>
      {label} · осталось {fmt(items.length - limit)}</button>}
  </>
}
