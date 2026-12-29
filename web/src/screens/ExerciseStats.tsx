// Статистика одного упражнения: график по выбранной метрике, ключевые числа, подсказка веса, все выполнения.
import {useMemo, useState} from 'react'
import {toggleFavorite} from '../data/actions'
import {useApp, usePlans, usePref} from '../data/hooks'
import {metricOf, series, type Entry, type Metric} from '../domain/analytics'
import {timed} from '../domain/exerciseMode'
import {assisted, epley, groupOf, isCounted, isWork, trend} from '../domain/metrics'
import {advice, currentGym} from '../domain/planning'
import {shiftDate, today} from '../domain/types'
import {Icon} from '../ui/icons'
import {count, Disclosure, Empty, fmt, fmtAgo, fmtClock, fmtDate, fmtVolume, LineChart, Seg, Stat, type Point} from '../ui/kit'
import {back, go} from '../ui/router'
import {exerciseName, More, SetChips, useAnalytics} from './statsParts'

type View = Metric | 'seconds' | 'distance'
const UNIT: Record<View, string> = {weight: 'кг', e1rm: 'кг', reps: 'повт.', volume: 'кг', seconds: '', distance: 'км'}
const PERIODS = [[90, '3 мес'], [180, '6 мес'], [365, 'Год'], [0, 'Всё время']] as const

const timedValue = (entry: Entry, view: 'seconds' | 'distance') =>
  entry.item.sets.filter(isCounted).reduce((n, set) => n + (view === 'seconds' ? set.seconds || 0 : set.distance || 0), 0)

export default function ExerciseStats({id = ''}: {id?: string}) {
  const {store} = useApp()
  const {index, records} = useAnalytics()
  const plans = usePlans()
  const training = usePref('training')
  const gyms = usePref('gyms')
  const library = usePref('library')
  const date = today()
  const entries = useMemo(() => index.get(id) || [], [index, id])
  const last = entries[0]
  const name = exerciseName(id, last?.item.name)
  const isTimed = last ? timed(last.item) : false
  const hasWeight = useMemo(() => entries.some(e => e.item.sets.some(set => isWork(set) && (set.weight || 0) > 0)), [entries])
  const [picked, setPicked] = useState<View | null>(null)
  const [period, setPeriod] = useState<number>(0)
  const view: View = picked && (isTimed ? picked === 'seconds' || picked === 'distance' : picked !== 'seconds' && picked !== 'distance')
    ? picked : isTimed ? 'seconds' : hasWeight ? 'weight' : 'reps'
  const favorite = (library.favorites || []).includes(id)

  const from = period ? shiftDate(date, -period) : ''
  const points: Point[] = useMemo(() => {
    if (view !== 'seconds' && view !== 'distance') return series(entries, view, from)
    let best = 0, seen = false
    const out: Point[] = []
    for (let i = entries.length - 1; i >= 0; i--) {
      const y = timedValue(entries[i], view)
      if (!(y > 0)) continue
      if (entries[i].workout.date >= from) out.push({x: entries[i].workout.date, y, mark: seen && y > best})
      best = Math.max(best, y); seen = true
    }
    return out
  }, [entries, view, from])

  const summary = useMemo(() => {
    let weight = 0, weightReps = 0, e1rm = 0, sets = 0, reps = 0, seconds = 0, distance = 0, longest = 0
    const repsAt = new Map<number, number>()
    for (const {item} of entries) for (const set of item.sets) {
      if (!isCounted(set)) continue
      sets++; reps += set.reps || 0; seconds += set.seconds || 0; distance += set.distance || 0; longest = Math.max(longest, set.seconds || 0)
      if (!isWork(set)) continue
      const w = set.weight || 0, r = set.reps || 0
      if (w > weight || (w === weight && r > weightReps)) { weight = w; weightReps = r }
      e1rm = Math.max(e1rm, epley(w, r))
      if (w > 0 && r > (repsAt.get(w) || 0)) repsAt.set(w, r)
    }
    return {weight, weightReps, e1rm, sets, reps, seconds, distance, longest, bestReps: Math.max(0, ...entries.map(e => metricOf(e.item, 'reps'))),
      repsAt: [...repsAt.entries()].sort((a, b) => b[0] - a[0])}
  }, [entries])

  const strength = useMemo(() => {
    const seen = new Set<string>()
    return trend(entries.slice(0, 16).map(e => e.workout).filter(w => !seen.has(w.id) && !!seen.add(w.id)), id)
  }, [entries, id])
  const next = useMemo(() => {
    if (!last) return null
    const active = plans.find(p => p.id === training.activePlan) || plans[0]
    const config = active?.days.flatMap(day => day.items).find(item => item.exerciseId === id)
    return advice(last.item, training, currentGym(gyms), config || last.item)
  }, [last, plans, training, gyms, id])
  const shown = useMemo(() => (from ? entries.filter(e => e.workout.date >= from) : entries), [entries, from])
  const recordSet = useMemo(() => {
    const ids = new Set<string>()
    for (const {workout} of entries) if (records.get(workout.id)?.some(r => r.exerciseId === id)) ids.add(workout.id)
    return ids
  }, [entries, records, id])

  const change = points.length > 1 ? points[points.length - 1].y - points[0].y : null
  const format = view === 'seconds' ? fmtClock : view === 'volume' ? (n: number) => fmtVolume(n)[0] : fmt
  const unit = view === 'volume' && points.some(p => p.y >= 10000) ? '' : UNIT[view]
  const target = Number(last?.item.reps.match(/\d+/g)?.at(-1)) || 0

  return <div className="page">
    <button className="back" onClick={() => back('/progress')}><Icon name="back" size={20}/>Прогресс</button>
    <header className="page-head">
      <div className="grow"><div className="eyebrow">{groupOf({name})}</div><h1 className="h1 wrap">{name}</h1></div>
      <div className="page-tools">
        <button className="icon-btn" aria-pressed={favorite} aria-label={favorite ? 'Убрать из избранного' : 'Добавить в избранное'} onClick={() => void toggleFavorite(store, id)}>
          <Icon name="star" fill={favorite ? 'var(--gold-fill)' : 'none'} stroke={favorite ? 'var(--gold-fill)' : 'currentColor'}/></button>
      </div>
    </header>

    {!last ? <Empty icon="chart" title="Пока нет записей" text="Статистика появится после первой завершённой тренировки с этим упражнением: график, лучшие подходы и подсказка веса.">
      <button className="btn primary" onClick={() => go('/?start=1')}>Начать тренировку</button>
    </Empty> : <>
      <div className="cols">
        <div>
          <section className="panel" aria-label="График">
            <div className="col gap2">
              {isTimed
                ? <Seg label="Показатель" value={view} onChange={setPicked} options={[['seconds', 'Время'], ['distance', 'Дистанция']]}/>
                : <Seg label="Показатель" value={view} onChange={setPicked} options={hasWeight
                  ? [['weight', 'Вес'], ['e1rm', 'Максимум'], ['reps', 'Повторы'], ['volume', 'Тоннаж']] : [['reps', 'Повторы']]}/>}
              <Seg label="Период" value={period} onChange={setPeriod} options={PERIODS}/>
            </div>
            <div className="mt4"><LineChart points={points} unit={unit} format={format}/></div>
            {change != null && <p className="caption mt2">
              За период: <b className={change > 0 ? 'good' : change < 0 ? 'bad' : ''}>{change > 0 ? '+' : change < 0 ? '−' : ''}{format(Math.abs(Math.round(change * 10) / 10))} {unit}</b>
              {' · '}{count(points.length, 'тренировка', 'тренировки', 'тренировок')}{points.some(p => p.mark) && ' · золотые точки — рекорды по этому показателю'}
            </p>}
            {view === 'e1rm' && <p className="caption mt2">Расчётный максимум — оценка по формуле Эпли: вес × (1 + повторы / 30). Считается только для подходов на 1–10 повторов.</p>}
            {view === 'weight' && assisted(name) && <p className="caption mt2">В гравитроне вес — это противовес: чем он меньше, тем тяжелее.</p>}
          </section>

          {!isTimed && <section className="section" aria-label="Тренд и подсказка">
            <div className="list">
              <div className="item">
                <span className="item-icon"><Icon name="chart" size={22}/></span>
                <span className="grow"><span className="item-title" style={{display: 'block'}}>
                  {strength.status === 'up' ? 'Сила растёт' : strength.status === 'down' ? 'Сила снижается' : strength.status === 'steady' ? 'Сила держится' : 'Тренд пока не посчитать'}</span>
                  <span className="item-sub">{strength.status === 'insufficient'
                    ? `Нужно 4 тренировки с рабочими подходами на 1–10 повторов, сейчас ${strength.count}.`
                    : `Расчётный максимум: две последние тренировки против двух предыдущих, ${strength.change! > 0 ? '+' : strength.change! < 0 ? '−' : ''}${fmt(Math.abs(strength.change!))}%`}</span></span>
              </div>
              {next && <div className="item">
                <span className="item-icon"><Icon name="target" size={22}/></span>
                <span className="grow"><span className="item-title" style={{display: 'block'}}>
                  {next.increase ? `В следующий раз попробуй ${fmt(next.weight)} кг` : `В следующий раз — те же ${fmt(next.weight)} кг`}</span>
                  <span className="item-sub">{next.increase
                    ? 'В прошлый раз все рабочие подходы дошли до верхней границы повторов.'
                    : target ? `Сначала доведи все рабочие подходы до ${target} повторов, потом прибавляй.` : 'Сначала добери повторы, потом прибавляй.'}
                    {' '}Это ориентир, а не предписание.</span></span>
              </div>}
            </div>
          </section>}
        </div>

        <div>
          <section className="section" aria-label="Ключевые числа">
            <div className="section-head"><h2 className="h2">За всё время</h2></div>
            {isTimed ? <div className="stats four">
              <Stat value={fmtClock(summary.longest)} label="Лучший подход"/>
              <Stat value={fmtClock(summary.seconds)} label="Всего времени"/>
              <Stat value={summary.distance ? fmt(Math.round(summary.distance * 10) / 10) : '—'} unit={summary.distance ? 'км' : undefined} label="Дистанция"/>
              <Stat value={fmt(entries.length)} label={`Выполнений · ${fmtAgo(last.workout.date, date)}`}/>
            </div> : <div className="stats four">
              {hasWeight
                ? <Stat value={fmt(summary.weight)} unit="кг" label={`Лучший вес · ${summary.weightReps} повт.`}/>
                : <Stat value={fmt(summary.bestReps)} label="Лучший подход, повторов"/>}
              {hasWeight
                ? <Stat value={summary.e1rm ? fmt(Math.round(summary.e1rm * 10) / 10) : '—'} unit={summary.e1rm ? 'кг' : undefined} label="Расчётный максимум"/>
                : <Stat value={fmt(summary.reps)} label="Всего повторов"/>}
              <Stat value={fmt(summary.sets)} label="Подходов"/>
              <Stat value={fmt(entries.length)} label={`Выполнений · ${fmtAgo(last.workout.date, date)}`}/>
            </div>}
          </section>

          {summary.repsAt.length > 0 && !assisted(name) && <section className="section">
            <div className="panel tight">
              <Disclosure title="Лучшие повторы по весу" sub={`${count(summary.repsAt.length, 'вес', 'веса', 'весов')} в рабочих подходах`} open={summary.repsAt.length <= 8}>
                <div className="stats-pairs">
                  {summary.repsAt.map(([weight, reps]) => <div key={weight}><b>{fmt(weight)} × {reps}</b><span>кг × повт.</span></div>)}
                </div>
              </Disclosure>
            </div>
          </section>}
        </div>
      </div>

      <section className="section" aria-label="Все выполнения">
        <div className="section-head"><h2 className="h2">Выполнения</h2>
          <span className="caption">{period ? `${fmt(shown.length)} из ${fmt(entries.length)}` : count(entries.length, 'запись', 'записи', 'записей')}</span></div>
        {shown.length ? <More items={shown} page={8} key={period}>{({workout, item}, i) => <li key={workout.id + i}>
          <button className="stats-entry" onClick={() => go('/workout/' + workout.id)}>
            <span className="row-b">
              <span><b>{fmtDate(workout.date)}</b> <span className="muted small">· {workout.name}</span></span>
              <span className="row gap2">{recordSet.has(workout.id) && <span className="tag gold">рекорд</span>}<Icon name="next" size={20} className="dim"/></span>
            </span>
            <SetChips item={item}/>
            {item.note && <span className="caption wrap">{item.note}</span>}
          </button>
        </li>}</More> : <p className="caption">За выбранный период упражнение не выполнялось. Выбери период длиннее.</p>}
      </section>
    </>}
  </div>
}
