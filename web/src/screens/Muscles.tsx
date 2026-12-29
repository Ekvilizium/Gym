// Карта нагрузки по мышцам: 3D-модель и список групп в пяти режимах.
import {lazy, Suspense, useMemo, useState} from 'react'
import {usePlans, usePref, useWorkouts} from '../data/hooks'
import {MUSCLES} from '../domain/metrics'
import {breakdown, growth, hasSubAreas, modeValue, muscleRows, sortRows, type MapMode, type MuscleRow} from '../domain/muscleMap'
import {today} from '../domain/types'
import {Icon} from '../ui/icons'
import {count, Empty, fmt, fmtDate, HBar, Seg, Sheet, Stat} from '../ui/kit'
import {back, go} from '../ui/router'
import './Muscles.css'

const MuscleModel = lazy(() => import('./MuscleModel'))

const PERIODS = [[7, '7 дней'], [14, '14 дней'], [30, '30 дней'], [90, '90 дней'], [365, 'Год']] as const
const MODES = [['fact', 'Факт'], ['indirect', 'Косвенно'], ['recency', 'Давность'], ['plan', 'План'], ['growth', 'Рост']] as const
const MODE_NOTE: Record<MapMode, string> = {
  fact: 'Рабочие подходы упражнений, где группа основная.',
  indirect: 'Прямые подходы плюс половина подхода за упражнения, где группа помогает. Серым — косвенная часть.',
  recency: 'Чем ярче, тем недавнее прямая нагрузка. Это ориентир по записям, а не оценка восстановления.',
  plan: 'Подходы за один проход активной программы.',
  growth: 'На сколько прямых подходов больше, чем за предыдущий такой же период.',
}
const NOTE = 'Дни с последней нагрузки — ориентир по записям, а не оценка восстановления.'

const signed = (n: number) => (n > 0 ? '+' : n < 0 ? '−' : '') + fmt(Math.abs(Math.round(n * 10) / 10))

function hasWebGL() {
  try {
    const canvas = document.createElement('canvas')
    return !!(window.WebGLRenderingContext && (canvas.getContext('webgl2') || canvas.getContext('webgl')))
  } catch { return false }
}

function rightText(row: MuscleRow, mode: MapMode) {
  switch (mode) {
    case 'fact': return fmt(row.direct)
    case 'indirect': return fmt(row.direct + row.indirect)
    case 'recency': return row.days == null ? '—' : row.days === 0 ? 'сегодня' : `${fmt(row.days)} дн.`
    case 'plan': return fmt(row.planned)
    case 'growth': return signed(row.direct - row.previous)
  }
}

function GroupSheet({row, period, date, onClose}: {row: MuscleRow; period: string; date: string; onClose: () => void}) {
  const change = growth(row.direct, row.previous)
  const parts = hasSubAreas(row.name) ? breakdown(row.exercises, row.name) : []
  return <Sheet title={row.name} onClose={onClose}>
    <p className="caption">За период: {period}</p>
    <div className="muscles-facts mt4">
      <Stat value={fmt(row.direct)} label="Рабочих подходов"/>
      <Stat value={row.days == null ? '—' : fmt(row.days)} label={row.days == null ? 'Нагрузки ещё не было' : 'Дней с последней нагрузки'}/>
      <Stat value={fmt(row.indirect)} label="Косвенная нагрузка, подходов"/>
      <Stat value={signed(change.diff)} label={`К прошлому периоду (было ${fmt(row.previous)})`}
        delta={change.percent != null && change.diff !== 0 ? <div className={'delta ' + (change.diff > 0 ? 'good' : 'bad')}>{signed(change.percent)}%</div> : undefined}/>
    </div>
    <p className="caption mt4">{row.last ? `Последняя прямая нагрузка — ${fmtDate(row.last)}${row.last === date ? ' (сегодня)' : ''}. ` : ''}{NOTE}</p>
    {row.planned > 0 && <p className="well small mt4">В активной программе на эту группу — {count(row.planned, 'подход', 'подхода', 'подходов')} за проход.</p>}

    {parts.length > 0 && <div className="mt6">
      <h3 className="h3">По частям</h3>
      <div className="mt2 muscles-parts">{parts.map(part => <HBar key={part.name} label={part.name} value={part.sets} max={parts[0].sets}/>)}</div>
      <p className="caption mt2">Деление ориентировочное — по названию упражнения.</p>
    </div>}

    <div className="mt6">
      <h3 className="h3">Упражнения за период</h3>
      {row.exercises.length ? <ul className="plain-list mt2">
        {row.exercises.map(exercise => <li key={exercise.name} className="row-b">
          <span className="wrap">{exercise.name}</span>
          <span className="num muted" style={{fontSize: 18, flex: 'none'}}>{count(exercise.sets, 'подход', 'подхода', 'подходов')}</span></li>)}
      </ul> : <p className="muted mt2">За этот период прямой нагрузки не было. Попробуй период подлиннее или добавь упражнение на эту группу в программу.</p>}
    </div>
  </Sheet>
}

export default function Muscles() {
  const workouts = useWorkouts()
  const plans = usePlans()
  const training = usePref('training')
  const date = today()
  const [period, setPeriod] = useState<number>(7)
  const [mode, setMode] = useState<MapMode>('fact')
  const [group, setGroup] = useState('')
  const [details, setDetails] = useState(false)
  const [webgl] = useState(hasWebGL)

  const plan = useMemo(() => plans.find(p => p.id === training.activePlan) || plans[0], [plans, training.activePlan])
  const rows = useMemo(() => muscleRows(workouts, date, period, plan), [workouts, date, period, plan])
  const sorted = useMemo(() => sortRows(rows, mode, period), [rows, mode, period])
  const max = useMemo(() => Math.max(0, ...rows.map(row => modeValue(row, mode, period))), [rows, mode, period])
  const levels = useMemo(() => Object.fromEntries(rows.map(row => [row.name, max ? modeValue(row, mode, period) / max : 0])), [rows, mode, period, max])
  const total = useMemo(() => rows.reduce((n, row) => n + row.direct, 0), [rows])
  const loaded = useMemo(() => rows.filter(row => (MUSCLES as readonly string[]).includes(row.name) && row.direct > 0).length, [rows])
  const selected = rows.find(row => row.name === group)
  const periodLabel = PERIODS.find(([days]) => days === period)![1].toLowerCase()
  const anyHistory = rows.some(row => row.last)

  return <div className="page">
    <button className="back" onClick={() => back('/progress')}><Icon name="back" size={20}/>Прогресс</button>
    <header className="page-head"><h1 className="h1">Карта нагрузки</h1></header>

    <div className="chips" role="group" aria-label="Период">
      {PERIODS.map(([days, label]) => <button key={days} className="chip" aria-pressed={period === days} onClick={() => setPeriod(days)}>{label}</button>)}
    </div>

    {!anyHistory && !plan ? <Empty icon="body" title="Пока нечего показать"
      text="Карта строится по завершённым тренировкам. Запиши первую — и здесь появится нагрузка по группам мышц.">
      <button className="btn primary" onClick={() => go('/?start=1')}>Начать тренировку</button>
    </Empty> : <div className="cols mt6">
      <section className="muscles-model" aria-label="Модель">
        <div className="muscles-modes"><Seg label="Режим карты" value={mode} options={MODES} onChange={setMode}/></div>
        <p className="caption mt2" style={{minHeight: 38}}>{MODE_NOTE[mode]}</p>
        <div className="mt2">
          {webgl ? <Suspense fallback={<div className="model"><div className="skeleton" style={{position: 'absolute', inset: 0, borderRadius: 0}} role="status" aria-label="Загрузка анатомической модели"/></div>}>
            <MuscleModel levels={levels} group={group} onSelect={setGroup}/>
          </Suspense> : <p className="banner" role="status"><Icon name="info" size={20}/>На этом устройстве 3D недоступно. Все данные есть в списке групп.</p>}
        </div>
        {webgl && <div className="muscles-pick">
          {selected ? <>
            <span><b>{selected.name}</b> · <span className="num" style={{fontSize: 20, fontWeight: 600}}>{rightText(selected, mode)}</span></span>
            <span className="row gap2">
              <button className="btn sm" onClick={() => setDetails(true)}>Подробнее</button>
              <button className="btn quiet sm" onClick={() => setGroup('')}>Снять выбор</button>
            </span>
          </> : <span className="caption">Поверни модель пальцем, коснись мышцы — выделится её группа.</span>}
        </div>}
        {webgl && <p className="caption mt2">3D-модель Écorché, лицензия CC BY-SA 4.0 ·{' '}
          <a href="/models/ATTRIBUTION.md" target="_blank" rel="noopener noreferrer">авторство и изменения</a></p>}
      </section>

      <div>
        <section className="section" aria-label="Итоги периода">
          <div className="stats two">
            <Stat value={fmt(total)} label="Рабочих подходов"/>
            <Stat value={loaded} unit={`из ${MUSCLES.length}`} label="Групп с нагрузкой"/>
          </div>
        </section>

        <section className="section">
          <div className="section-head"><h2 className="h2">По группам</h2></div>
          <div className="list">
            {sorted.map(row => <button key={row.name} className="muscles-row" aria-pressed={group === row.name}
              aria-label={`${row.name}: ${rightText(row, mode)}. Открыть подробности`}
              onClick={() => { setGroup(row.name); setDetails(true) }}>
              <HBar label={row.name} max={max} right={rightText(row, mode)}
                value={mode === 'indirect' ? row.direct : modeValue(row, mode, period)} sub={mode === 'indirect' ? row.indirect : undefined}/>
            </button>)}
          </div>
          {mode === 'plan' && !plan && <p className="banner info mt2"><Icon name="info" size={20}/>
            <span>Активной программы нет — план сравнить не с чем. <a href="#/plans">Выбрать программу</a></span></p>}
          <p className="caption mt2">Учитываются завершённые тренировки и выполненные рабочие подходы. {NOTE}</p>
        </section>
      </div>
    </div>}

    {details && selected && <GroupSheet row={selected} period={periodLabel} date={date} onClose={() => setDetails(false)}/>}
  </div>
}
