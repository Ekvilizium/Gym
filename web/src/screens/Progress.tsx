// Прогресс: сводка за период с переходами вглубь — упражнение, история, мышцы, замеры.
import {useMemo, useState} from 'react'
import {usePlans} from '../data/hooks'
import {bodyweightSummary, cardioSummary, heatmap, periodRange, topExercises, type Entry, type Period} from '../domain/analytics'
import {identity} from '../domain/exerciseDatabase'
import {epley, groupOf, minutes, MUSCLES, setsDone, totals, trend, volume, weekly, type Finished} from '../domain/metrics'
import {today} from '../domain/types'
import {Icon} from '../ui/icons'
import {BarChart, count, Delta, Disclosure, Empty, fmt, fmt0, fmtAgo, fmtClock, fmtDate, fmtDateShort, fmtDuration, fmtVolume, plural, Row, Seg, Sheet, Stat} from '../ui/kit'
import {go} from '../ui/router'
import Picker from '../workout/Picker'
import {More, openExercise, RECORD_LABEL, TrendTag, useAnalytics} from './statsParts'

const PERIODS = [[7, '7 дней'], [30, '30 дней'], [90, '90 дней'], [0, 'Всё']] as const
const HEAT_WEEKS = 16
type Bar = 'volume' | 'workouts' | 'sets' | 'minutes'
const BAR_UNIT: Record<Bar, string> = {volume: '', workouts: 'трен.', sets: 'подх.', minutes: 'мин'}

const sum = (list: Finished[], from: string, to: string) => {
  const t = {count: 0, volume: 0, sets: 0, minutes: 0}
  for (const w of list) if (w.date >= from && w.date <= to) { t.count++; t.volume += volume(w); t.sets += setsDone(w); t.minutes += minutes(w) }
  return t
}
const trendOf = (entries: Entry[], id: string) => {
  const seen = new Set<string>()
  return trend(entries.slice(0, 16).map(e => e.workout).filter(w => !seen.has(w.id) && !!seen.add(w.id)), id)
}

// ── Сравнение периодов ─────────────────────────────────────────────────────────────────
function Compare({finished, index, initial, onClose}: {finished: Finished[]; index: Map<string, Entry[]>; initial: number; onClose: () => void}) {
  const plans = usePlans()
  const date = today()
  const [length, setLength] = useState<number>(initial || 30)
  const [custom, setCustom] = useState(() => { const r = periodRange(initial || 30, date); return {aFrom: r.from, aTo: r.to, bFrom: r.prevFrom, bTo: r.prevTo} })
  const [plan, setPlan] = useState('')
  const [muscle, setMuscle] = useState('')
  const [exercise, setExercise] = useState('')
  const range = useMemo(() => {
    if (!length) return custom
    const r = periodRange(length, date)
    return {aFrom: r.from, aTo: r.to, bFrom: r.prevFrom, bTo: r.prevTo}
  }, [length, custom, date])
  const exercises = useMemo(() => [...index.entries()].map(([id, entries]) => ({id, name: entries[0].item.name}))
    .filter(x => !muscle || groupOf(x) === muscle).sort((a, b) => a.name.localeCompare(b.name, 'ru')), [index, muscle])
  const usedPlans = useMemo(() => { const used = new Set(finished.map(w => w.planId)); return plans.filter(p => used.has(p.id)) }, [finished, plans])
  const filtered = !!(plan || muscle || exercise)
  const [a, b] = useMemo(() => {
    const filter = filtered ? (item: {name: string; exerciseId: string}, workout: Finished) =>
      (!plan || workout.planId === plan) && (!muscle || groupOf(item) === muscle) && (!exercise || item.exerciseId === exercise) : undefined
    return [totals(finished, range.aFrom, range.aTo, filter), totals(finished, range.bFrom, range.bTo, filter)]
  }, [finished, range, plan, muscle, exercise, filtered])
  const valid = range.aFrom <= range.aTo && range.bFrom <= range.bTo
  const rows: {label: string; a: number; b: number; unit?: string; format?: (n: number) => string; hide?: boolean}[] = [
    {label: 'Тренировки', a: a.workouts, b: b.workouts},
    {label: 'Тренировочные дни', a: a.days.size, b: b.days.size},
    {label: 'Упражнения', a: a.exercises.size, b: b.exercises.size},
    {label: 'Подходы', a: a.sets, b: b.sets},
    {label: 'Повторы', a: a.reps, b: b.reps},
    {label: 'Тоннаж', a: Math.round(a.volume), b: Math.round(b.volume), unit: 'кг', format: fmt0},
    {label: 'Тоннаж за тренировку', a: a.workouts ? Math.round(a.volume / a.workouts) : 0, b: b.workouts ? Math.round(b.volume / b.workouts) : 0, unit: 'кг', format: fmt0},
    {label: 'Время в зале', a: a.minutes, b: b.minutes, unit: 'мин', format: fmt0, hide: filtered},
    {label: 'Кардио и время', a: Math.round(a.seconds / 60), b: Math.round(b.seconds / 60), unit: 'мин', format: fmt0, hide: !a.seconds && !b.seconds},
    {label: 'Дистанция', a: Math.round(a.distance * 10) / 10, b: Math.round(b.distance * 10) / 10, unit: 'км', hide: !a.distance && !b.distance},
  ]
  const dateField = (label: string, key: keyof typeof custom) => <label className="field"><span>{label}</span>
    <input className="input" type="date" max={date} value={custom[key]} onChange={event => setCustom({...custom, [key]: event.target.value})}/></label>

  return <Sheet title="Сравнение периодов" onClose={onClose} full>
    <Seg label="Длина периодов" value={length} onChange={setLength} options={[[7, '7 дней'], [30, '30 дней'], [90, '90 дней'], [0, 'Свои даты']]}/>
    {!length && <div className="stats-filters two mt4">
      {dateField('Период А: с', 'aFrom')}{dateField('Период А: по', 'aTo')}{dateField('Период Б: с', 'bFrom')}{dateField('Период Б: по', 'bTo')}
    </div>}
    <div className="stats-filters mt4">
      <label className="field"><span>Программа</span>
        <select className="select" value={plan} onChange={event => setPlan(event.target.value)}>
          <option value="">Все программы</option>{usedPlans.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
      <label className="field"><span>Группа мышц</span>
        <select className="select" value={muscle} onChange={event => { setMuscle(event.target.value); setExercise('') }}>
          <option value="">Все группы</option>{MUSCLES.map(m => <option key={m} value={m}>{m}</option>)}</select></label>
      <label className="field"><span>Упражнение</span>
        <select className="select" value={exercise} onChange={event => setExercise(event.target.value)}>
          <option value="">Все упражнения</option>{exercises.map(x => <option key={x.id} value={x.id}>{x.name}</option>)}</select></label>
    </div>
    {!valid ? <p className="banner bad mt4">Начало периода позже его конца — поправь даты.</p> : <table className="stats-table mt6">
      <thead><tr><th scope="col">Показатель</th>
        <th scope="col">А · {fmtDateShort(range.aFrom)} – {fmtDateShort(range.aTo)}</th>
        <th scope="col">Б · {fmtDateShort(range.bFrom)} – {fmtDateShort(range.bTo)}</th>
        <th scope="col">А − Б</th></tr></thead>
      <tbody>{rows.filter(r => !r.hide).map(r => {
        const diff = Math.round((r.a - r.b) * 10) / 10, show = r.format || fmt
        return <tr key={r.label}><td>{r.label}{r.unit && <span className="dim">, {r.unit}</span>}</td><td>{show(r.a)}</td><td>{show(r.b)}</td>
          <td className={diff > 0 ? 'up' : diff < 0 ? 'dn' : 'dim'}>{diff > 0 ? '+' : diff < 0 ? '−' : ''}{show(Math.abs(diff))}</td></tr>
      })}</tbody>
    </table>}
    <p className="caption mt4">Считаются выполненные подходы без разминки. {filtered ? 'Со включённым фильтром время в зале не показывается: оно записано на тренировку целиком.' : ''}</p>
  </Sheet>
}

export default function Progress() {
  const {finished, index, records} = useAnalytics()
  const date = today()
  const [period, setPeriod] = useState<Period>(30)
  const [bar, setBar] = useState<Bar>('volume')
  const [search, setSearch] = useState(false)
  const [compare, setCompare] = useState(false)
  const range = useMemo(() => periodRange(period, date), [period, date])

  const stats = useMemo(() => ({now: sum(finished, range.from, range.to), before: range.prevFrom ? sum(finished, range.prevFrom, range.prevTo) : null}), [finished, range])
  const weeks = useMemo(() => {
    const first = finished.at(-1)?.date
    const span = first ? Math.ceil((Date.parse(date) - Date.parse(first)) / 604800000) + 1 : 8
    return weekly(finished, period === 90 ? 13 : period ? 8 : Math.max(8, Math.min(26, span)), date)
  }, [finished, period, date])
  const heat = useMemo(() => heatmap(finished, HEAT_WEEKS, date), [finished, date])
  const top = useMemo(() => topExercises(index, range.from, range.to, 8).map(x => ({...x, trend: trendOf(index.get(x.exerciseId) || [], x.exerciseId)})), [index, range])
  const recent = useMemo(() => finished.filter(w => w.date >= range.from && w.date <= range.to).flatMap(w => records.get(w.id) || []), [finished, records, range])
  const cardio = useMemo(() => cardioSummary(index, range.from, range.to), [index, range])
  const own = useMemo(() => bodyweightSummary(index, range.from, range.to), [index, range])

  const [vol, volUnit] = fmtVolume(stats.now.volume)
  const hours = stats.now.minutes >= 600
  const activeDays = heat.filter(d => d.sets > 0).length
  const delta = (now: number, before: number | null | undefined, unit = '') => before == null ? undefined : <Delta now={now} before={before} unit={unit}/>
  const periodText = period ? `за ${period} ${plural(period, 'день', 'дня', 'дней')}` : 'за всё время'
  const cardioTotal = cardio.reduce((t, r) => ({seconds: t.seconds + r.seconds, distance: t.distance + r.distance}), {seconds: 0, distance: 0})

  const links = <section className="section" aria-label="Разделы">
    <div className="list">
      <Row icon="history" title="История тренировок" sub="Список по месяцам, календарь, корзина" onClick={() => go('/history')}/>
      <Row icon="body" title="Нагрузка по мышцам" sub="Подходы по группам и карта тела" onClick={() => go('/muscles')}/>
      <Row icon="ruler" title="Замеры тела" sub="Вес и обхваты" onClick={() => go('/body')}/>
      <Row icon="target" title="Что проверить" sub="Плато, спады, где можно прибавить" onClick={() => go('/insights')}/>
    </div>
  </section>

  if (!finished.length) return <div className="page">
    <header className="page-head"><h1 className="h1">Прогресс</h1></header>
    <div className="cols">
      <Empty icon="chart" title="Пока нечего показывать" text="После первой завершённой тренировки здесь появятся тоннаж, рабочие веса, рекорды и карта активности.">
        <button className="btn primary" onClick={() => go('/?start=1')}>Начать тренировку</button></Empty>
      <div>{links}</div>
    </div>
  </div>

  return <div className="page">
    <header className="page-head">
      <h1 className="h1">Прогресс</h1>
      <div className="page-tools"><button className="btn quiet sm" onClick={() => go('/history')}><Icon name="history" size={20}/>История</button></div>
    </header>
    <div style={{maxWidth: 460}}><Seg label="Период" value={period} onChange={setPeriod} options={PERIODS}/></div>

    <section className="section" aria-label={`Итоги ${periodText}`} style={{marginTop: 'var(--s6)'}}>
      <div className="stats four">
        <Stat value={fmt(stats.now.count)} label="Тренировки" delta={delta(stats.now.count, stats.before?.count)}/>
        <Stat value={vol} unit={volUnit} label="Тоннаж" delta={delta(Math.round(stats.now.volume), stats.before && Math.round(stats.before.volume), ' кг')}/>
        <Stat value={fmt(stats.now.sets)} label="Подходы" delta={delta(stats.now.sets, stats.before?.sets)}/>
        <Stat value={hours ? fmt(Math.round(stats.now.minutes / 6) / 10) : fmt(stats.now.minutes)} unit={hours ? 'ч' : 'мин'} label="В зале"
          delta={delta(stats.now.minutes, stats.before?.minutes, ' мин')}/>
      </div>
      <p className="caption mt2">{period ? `Сравнение — с предыдущими ${period} днями.` : `Вся история с ${fmtDate(finished.at(-1)!.date)}.`}</p>
    </section>

    <div className="cols" style={{marginTop: 'var(--s8)'}}>
      <div>
        <section className="panel" aria-label="По неделям">
          <div className="row-b" style={{flexWrap: 'wrap'}}>
            <h2 className="h2">По неделям</h2>
            <Seg label="Показатель" value={bar} onChange={setBar} options={[['volume', 'Тоннаж'], ['workouts', 'Тренировки'], ['sets', 'Подходы'], ['minutes', 'Время']]}/>
          </div>
          <div className="mt4">
            <BarChart unit={BAR_UNIT[bar]} format={bar === 'volume' ? n => fmtVolume(n).join(' ') : fmt0}
              bars={weeks.map(w => ({label: fmtDateShort(w.start), value: w[bar], title: `неделя с ${fmtDate(w.start)}`}))}/>
          </div>
          <p className="caption mt2">Последние {weeks.length} {plural(weeks.length, 'неделя', 'недели', 'недель')}; правый столбец — текущая. Наведи или коснись столбца, чтобы увидеть значение.</p>
        </section>

        <section className="section">
          <div className="section-head"><h2 className="h2">Рабочие веса</h2><button onClick={() => setSearch(true)}>Найти упражнение</button></div>
          {top.length ? <>
            <ul className="list">
              {top.map(x => <li key={x.exerciseId}><Row title={x.name} onClick={() => go(openExercise(x.exerciseId))}
                sub={`${x.times} ${plural(x.times, 'раз', 'раза', 'раз')} ${periodText} · ${fmtAgo(x.last, date)}`}
                right={<span className="row gap2" style={{flex: 'none'}}><TrendTag status={x.trend.status} change={x.trend.change}/>
                  <span className="stats-value">{x.best ? `${fmt(x.best.weight)} × ${x.best.reps ?? 0}` : x.reps ? `${x.reps} повт.` : '—'}<small>лучший подход</small></span></span>}/></li>)}
            </ul>
            <p className="caption mt2">Самые частые упражнения периода. Метка — тренд расчётного максимума за 4 последние тренировки: рост, держится или спад.</p>
          </> : <p className="muted">За этот период силовых упражнений нет. Выбери период длиннее или найди упражнение через поиск.</p>}
        </section>

        <section className="section">
          <div className="list">
            <Row icon="swap" title="Сравнение периодов" sub="Два периода рядом: по программе, группе мышц или упражнению" onClick={() => setCompare(true)}/>
          </div>
        </section>

        {cardio.length > 0 && <section className="section"><div className="panel tight">
          <Disclosure title="Кардио и время" open={cardio.length <= 3}
            sub={[fmtDuration(Math.round(cardioTotal.seconds / 60)), cardioTotal.distance ? `${fmt(Math.round(cardioTotal.distance * 10) / 10)} км` : ''].filter(Boolean).join(' · ') + ' ' + periodText}>
            <More items={cardio} page={5} className="plain-list">{r => <li key={r.exerciseId} style={{padding: 0}}>
              <Row title={r.name} onClick={() => go(openExercise(r.exerciseId))}
                sub={[`${r.sessions} ${plural(r.sessions, 'раз', 'раза', 'раз')}`, r.pace ? `темп ${fmtClock(r.pace * 60)} мин/км` : '', r.speed ? `${fmt(Math.round(r.speed * 10) / 10)} км/ч` : '', r.pulse ? `пульс ${r.pulse}` : ''].filter(Boolean).join(' · ')}
                right={<span className="stats-value">{fmtClock(r.seconds)}<small>{r.distance ? `${fmt(Math.round(r.distance * 10) / 10)} км` : 'время'}</small></span>}/></li>}</More>
            <p className="caption mt2">Темп и скорость считаются по подходам, где записана дистанция; пульс — средний, взвешенный по времени.</p>
          </Disclosure>
        </div></section>}

        {own.length > 0 && <section className="section"><div className="panel tight">
          <Disclosure title="Собственный вес" open={own.length <= 3} sub={`${count(own.reduce((n, r) => n + r.reps, 0), 'повтор', 'повтора', 'повторов')} ${periodText}`}>
            <More items={own} page={5} className="plain-list">{r => <li key={r.exerciseId} style={{padding: 0}}>
              <Row title={r.name} onClick={() => go(openExercise(r.exerciseId))}
                sub={`${count(r.sets, 'подход', 'подхода', 'подходов')} · лучший — ${r.best} повт.`}
                right={<span className="stats-value">{fmt(r.reps)}<small>повторов</small></span>}/></li>}</More>
            <p className="caption mt2">Подходы без дополнительного веса: считаются повторы, в тоннаж они не идут.</p>
          </Disclosure>
        </div></section>}
      </div>

      <div>
        <section className="section" aria-label="Активность">
          <div className="section-head"><h2 className="h2">Активность</h2>
            <span className="caption">{count(activeDays, 'тренировочный день', 'тренировочных дня', 'тренировочных дней')} за {HEAT_WEEKS} недель</span></div>
          <div className="panel tight">
            <div className="heat stats-heat" role="img" aria-label={`Карта активности за ${HEAT_WEEKS} недель: ${count(activeDays, 'тренировочный день', 'тренировочных дня', 'тренировочных дней')}`}>
              {heat.map(d => <i key={d.date} className={(d.level ? 'l' + d.level : '') + (d.future ? ' future' : '')}
                title={`${fmtDate(d.date)}${d.sets ? ' · ' + count(d.sets, 'подход', 'подхода', 'подходов') : ''}`}/>)}
            </div>
            <div className="row-b mt4">
              <span className="caption">с {fmtDate(heat[0].date)}, недели — столбцами</span>
              <span className="stats-legend">меньше<i/><i className="l1"/><i className="l2"/><i className="l3"/>больше подходов</span>
            </div>
          </div>
        </section>

        <section className="section">
          <div className="section-head"><h2 className="h2">Рекорды</h2><span className="caption">{recent.length ? `${recent.length} ${periodText}` : periodText}</span></div>
          {recent.length ? <>
            <More items={recent} page={5} key={period}>{(r, i) => {
              const max = epley(r.weight || 0, r.reps || 0)
              return <li key={r.exerciseId + r.date + i}><Row title={r.name} onClick={() => go(openExercise(r.exerciseId))}
                sub={<><span className="tag gold">{RECORD_LABEL[r.kind]}</span> {fmtAgo(r.date, date)}</>}
                right={<span className="stats-value gold">{fmt(r.weight)} × {r.reps}<small>{max ? `1ПМ ≈ ${fmt(Math.round(max * 10) / 10)} кг` : '1ПМ не считается'}</small></span>}/></li>
            }}</More>
            <p className="caption mt2">1ПМ — расчётный разовый максимум по формуле Эпли: вес × (1 + повторы / 30). Это оценка, а не измерение; считается только для подходов на 1–10 повторов.</p>
          </> : <p className="muted">Новых рекордов {periodText} нет. Рекорд — это больший вес, расчётный максимум или больше повторов с тем же весом, чем когда-либо раньше.</p>}
        </section>

        {links}
      </div>
    </div>

    {search && <Picker title="Статистика упражнения" multiple={false} onClose={() => setSearch(false)}
      onPick={([name]) => go(openExercise(identity(name)))}/>}
    {compare && <Compare finished={finished} index={index} initial={period} onClose={() => setCompare(false)}/>}
  </div>
}
