import {useEffect, useLayoutEffect, useMemo, useState, useRef} from 'react'
import {askStart, onStart, takeStart} from '../data/intent'
import {SyncBadge} from '../Shell'
import {activePlan, deleteWorkout, editWorkout, startWorkout} from '../data/actions'
import {useApp, useList, usePlans, usePref, useRecord, useWorkouts} from '../data/hooks'
import {stopRest} from '../data/rest'
import {finishedOnly, minutes, muscleLoad, recordsIn, setsDone, setsTotal, volume, weekStart} from '../domain/metrics'
import {chooseDay, estimateMinutes, phase, WEEKDAYS_SHORT} from '../domain/planning'
import {shiftDate, today, type DayLog, type PlanDay} from '../domain/types'
import {Icon} from '../ui/icons'
import {Confirm, count, Delta, fmt, fmtAgo, fmtDate, fmtDateFull, fmtDuration, fmtVolume, HBar, Ring, Row, Seg, Sheet, Stat} from '../ui/kit'
import {go, useRoute} from '../ui/router'
import Picker from '../workout/Picker'

const RECORD_LABEL = {weight: 'Рекорд веса', e1rm: 'Рекорд силы', reps: 'Рекорд повторов', volume: 'Рекорд объёма'} as const
const CHECKS = ['Сон', 'Энергия', 'Свежесть', 'Без боли', 'Настроение']

function Wellbeing({date, onClose}: {date: string; onClose: () => void}) {
  const {store} = useApp()
  const day = useRecord('day', date)
  const values = day?.check || [0, 0, 0, 0, 0]
  const set = (index: number, value: number) => {
    const check = [...values]; check[index] = value
    void store.put('day', date, {...(day || {date}), check} as DayLog)
  }
  return <Sheet title="Самочувствие сегодня" onClose={onClose} footer={<button className="btn primary wide" onClick={onClose}>Готово</button>}>
    <p className="muted small">Оценки от 1 (плохо) до 5 (отлично). Они помогают увидеть, как сон и усталость связаны с результатами. Это заметки для себя, а не медицинские показатели.</p>
    <div className="col gap4 mt4">
      {CHECKS.map((label, i) => <div key={label}><div className="label" style={{marginBottom: 6}}>{label}</div>
        <Seg label={label} value={values[i] || 0} onChange={value => set(i, value)} options={[[1, '1'], [2, '2'], [3, '3'], [4, '4'], [5, '5']]}/></div>)}
    </div>
  </Sheet>
}

/** Выбор тренировки: любой день любой программы, объединение дней, лимит времени, свободная тренировка. */
function Chooser({onClose, suggested}: {onClose: () => void; suggested?: string}) {
  const {store} = useApp()
  const plans = usePlans()
  const training = usePref('training')
  const workouts = useWorkouts()
  const active = activePlan(store)
  const [planId, setPlanId] = useState(active?.id)
  const plan = plans.find(p => p.id === planId) || plans[0]
  const [picked, setPicked] = useState<string[]>(suggested ? [suggested] : [])
  const [limit, setLimit] = useState(0)
  const [free, setFree] = useState(false)
  const since = weekStart(today())
  const days = plan?.days.filter(day => picked.includes(day.id)) || []
  const total = estimateMinutes(days.flatMap(day => day.items), training.rest ?? 90)
  const begin = () => {
    if (!plan || !days.length) return
    startWorkout(store, {plan, days, limit: limit || undefined})
    onClose(); go('/live')
  }
  if (free) return <Picker title="С чего начнём?" multiple={false} onClose={() => setFree(false)} onPick={([name]) => {
    startWorkout(store, {free: name, plan: undefined}); onClose(); go('/live')
  }}/>
  return <Sheet title="Выбор тренировки" onClose={onClose} footer={
    <button className="btn primary lg wide" disabled={!days.length} onClick={begin}>
      {days.length ? `Начать · ~${fmtDuration(limit && limit < total ? limit : total)}` : 'Выбери день'}</button>}>
    {plans.length > 1 && <label className="field"><span>Программа</span>
      <select className="select" value={plan?.id} onChange={event => { setPlanId(event.target.value); setPicked([]) }}>
        {plans.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>}
    {plan ? <div className="list mt4">
      {plan.days.map(day => {
        const on = picked.includes(day.id)
        const done = workouts.some(w => w.finished && !w.trashedAt && w.planId === plan.id && w.dayId === day.id && w.date >= since)
        return <button key={day.id} className="item" aria-pressed={on} onClick={() => setPicked(on ? picked.filter(x => x !== day.id) : [...picked, day.id])}>
          <span className={'mark' + (on ? ' on' : '')}><Icon name="check" size={16} strokeWidth={3}/></span>
          <span className="grow"><span className="item-title">{day.name}</span>
            <span className="item-sub" style={{display: 'block'}}>{[day.focus, count(day.items.length, 'упражнение', 'упражнения', 'упражнений'), `~${estimateMinutes(day.items, training.rest ?? 90)} мин`].filter(Boolean).join(' · ')}</span></span>
          {done && <span className="tag good">на этой неделе</span>}
        </button>
      })}
    </div> : <p className="muted">Программ пока нет. Можно начать свободную тренировку или создать программу.</p>}
    {picked.length > 1 && <p className="caption mt2">Выбрано несколько дней — они объединятся в одну тренировку.</p>}
    {plan && <div className="mt4"><div className="label" style={{marginBottom: 6}}>Сколько есть времени</div>
      <Seg label="Лимит времени" value={limit} onChange={setLimit} options={[[0, 'Без лимита'], [30, '30 мин'], [45, '45 мин'], [60, '60 мин']]}/>
      {limit > 0 && <p className="caption mt2">Останутся обязательные и самые приоритетные упражнения. Приоритет задаётся в редакторе программы.</p>}</div>}
    <div className="list mt6">
      <Row icon="bolt" title="Свободная тренировка" sub="Без программы: добавляй упражнения по ходу" onClick={() => setFree(true)}/>
      <Row icon="plans" title={plans.length ? 'Программы' : 'Создать программу'} sub="Свои и готовые шаблоны" onClick={() => { onClose(); go('/plans') }}/>
    </div>
  </Sheet>
}

export default function Today() {
  const {store, user} = useApp()
  const route = useRoute()
  const workouts = useWorkouts()
  const plans = usePlans()
  const training = usePref('training')
  const calendar = usePref('calendar')
  const profile = usePref('profile')
  const dayLogs = useList('day')
  const date = today()
  const [chooser, setChooser] = useState(false)
  const [wellbeing, setWellbeing] = useState(false)
  const [cancel, setCancel] = useState(false)

  const draft = useMemo(() => workouts.filter(w => !w.finished && !w.trashedAt).sort((a, b) => (b.startedAt || 0) - (a.startedAt || 0))[0], [workouts])
  const plan = useMemo(() => plans.find(p => p.id === training.activePlan) || plans[0], [plans, training.activePlan])
  const day: PlanDay | undefined = useMemo(() => plan && chooseDay(plan, date, workouts, {training, calendar}), [plan, date, workouts, training, calendar])
  const finished = useMemo(() => finishedOnly(workouts), [workouts])
  const doneToday = finished.filter(w => w.date === date)

  // Кнопка «+» в навигации и ярлык приложения: продолжить начатую или открыть выбор тренировки.
  const hasDraft = useRef(false)
  hasDraft.current = !!draft
  // Экран, скрытый Suspense (пока грузится следующий раздел), остаётся подписанным на намерение, но уже не на экране:
  // такой экземпляр не должен забирать нажатие «+» у того, который действительно показан.
  const shown = useRef(false)
  useLayoutEffect(() => { shown.current = true; return () => { shown.current = false } }, [])
  useEffect(() => {
    const act = () => { if (!shown.current || !takeStart()) return; if (hasDraft.current) go('/live'); else setChooser(true) }
    if (route.query.get('start') === '1') { askStart(); go('/', {replace: true}) }
    act()
    return onStart(act)
  }, [route.query])

  const week = useMemo(() => {
    const start = weekStart(date)
    return Array.from({length: 7}, (_, i) => {
      const d = shiftDate(start, i)
      return {date: d, done: finished.some(w => w.date === d), draft: draft?.date === d,
        planned: d >= date && (!!calendar.planned?.[d]?.length || (!!plan && plan.days.some(x => (x.weekday ?? -1) === new Date(d + 'T00:00:00Z').getUTCDay())))}
    })
  }, [date, finished, draft, calendar.planned, plan])

  const stats = useMemo(() => {
    const from = shiftDate(date, -6), prevFrom = shiftDate(date, -13), prevTo = shiftDate(date, -7)
    const sum = (a: string, b: string) => finished.filter(w => w.date >= a && w.date <= b)
      .reduce((t, w) => ({volume: t.volume + volume(w), minutes: t.minutes + minutes(w), sets: t.sets + setsDone(w), count: t.count + 1}), {volume: 0, minutes: 0, sets: 0, count: 0})
    return {now: sum(from, date), before: sum(prevFrom, prevTo)}
  }, [finished, date])
  const weekDone = week.filter(d => d.done).length
  const goal = training.goal || 3

  const records = useMemo(() => finished.slice(0, 10).flatMap(w => recordsIn(workouts, w)).slice(0, 4), [finished, workouts])
  const load = useMemo(() => {
    const {direct, indirect} = muscleLoad(workouts, weekStart(date), date)
    return [...direct.entries()].map(([name, sets]) => ({name, sets, extra: indirect.get(name) || 0})).sort((a, b) => b.sets - a.sets).slice(0, 6)
  }, [workouts, date])
  const lastSame = day && finished.find(w => w.planId === plan?.id && w.dayId === day.id)
  const cycle = phase(training, date)
  const checked = dayLogs.find(d => d.id === date)?.data.check?.some(Boolean)
  const [vol, volUnit] = fmtVolume(stats.now.volume)

  const begin = () => { if (plan && day) { startWorkout(store, {plan, days: [day]}); go('/live') } else setChooser(true) }

  return <div className="page">
    <header className="page-head">
      <div><div className="eyebrow">{fmtDateFull(date)}</div>
        <h1 className="h1">{profile.name || user.name ? `Привет, ${profile.name || user.name}` : 'Сегодня'}</h1></div>
      <div className="page-tools"><SyncBadge/></div>
    </header>

    <div className="cols">
      <div>
        {/* Главное действие дня */}
        <section className="panel" aria-label="Тренировка дня">
          {draft ? <>
            <div className="row-b"><span className="tag action">идёт тренировка</span><span className="caption">{draft.date === date ? 'начата сегодня' : 'начата ' + fmtAgo(draft.date, date)}</span></div>
            <h2 className="h1 mt2 wrap">{draft.name}</h2>
            <p className="muted mt2">Сделано подходов: <b className="num" style={{fontSize: 20, color: 'var(--ink)'}}>{setsDone(draft)}</b> из {setsTotal(draft)}</p>
            <button className="btn good lg wide mt4" onClick={() => go('/live')}><Icon name="play" size={22}/>Продолжить</button>
            <div className="btn-row mt2">
              {draft.date !== date && <button className="btn quiet sm" onClick={() => editWorkout(store, draft.id, w => { w.originalDate ||= w.date; w.date = date })}>Перенести на сегодня</button>}
              <button className="btn quiet sm" onClick={() => setCancel(true)}>Отменить тренировку</button>
            </div>
          </> : day && plan ? <>
            <div className="row-b"><span className="caption trunc">{plan.name}</span>{cycle && <span className="tag">{cycle}</span>}</div>
            <h2 className="h1 mt2 wrap">{day.name}</h2>
            <p className="muted">{[day.focus, count(day.items.length, 'упражнение', 'упражнения', 'упражнений'), `~${estimateMinutes(day.items, training.rest ?? 90)} мин`].filter(Boolean).join(' · ')}</p>
            <ol className="plain-list mt4" aria-label="Упражнения">
              {day.items.slice(0, 4).map(item => <li key={item.id} className="row-b" style={{padding: '9px 0'}}>
                <span className="trunc">{item.name}</span><span className="num muted" style={{fontSize: 18, flex: 'none'}}>{item.sets} × {item.reps}</span></li>)}
              {day.items.length > 4 && <li className="caption" style={{padding: '9px 0'}}>и ещё {day.items.length - 4}</li>}
            </ol>
            <button className="btn primary lg wide mt4" onClick={begin}><Icon name="play" size={22}/>Начать тренировку</button>
            <div className="row-b mt2">
              <span className="caption">{lastSame ? `В прошлый раз — ${fmtAgo(lastSame.date, date)}, ${count(setsDone(lastSame), 'подход', 'подхода', 'подходов')}` : doneToday.length ? 'Сегодня тренировка уже была' : ''}</span>
              <button className="btn ghost sm" onClick={() => setChooser(true)}>Другая</button>
            </div>
          </> : plan ? <>
            <span className="caption">{plan.name}</span>
            <h2 className="h1 mt2">{doneToday.length ? 'Тренировка сделана' : 'День отдыха'}</h2>
            <p className="muted mt2">{doneToday.length ? 'Сегодня уже записано: ' + doneToday.map(w => w.name).join(', ') + '.' : 'По расписанию сегодня тренировки нет. Можно отдохнуть или выбрать любой день программы.'}</p>
            <button className="btn primary lg wide mt4" onClick={() => setChooser(true)}>Выбрать тренировку</button>
          </> : <>
            <h2 className="h1">Начни с программы</h2>
            <p className="muted mt2">Собери свою или возьми готовый шаблон — приложение само подскажет, что тренировать сегодня. А можно просто начать и добавлять упражнения по ходу.</p>
            <div className="btn-row mt4">
              <button className="btn primary lg" onClick={() => go('/plans')}>Выбрать программу</button>
              <button className="btn lg" onClick={() => setChooser(true)}>Свободная тренировка</button>
            </div>
          </>}
        </section>

        <section className="section" aria-label="Неделя">
          <div className="section-head"><h2 className="h2">Неделя</h2><button onClick={() => go('/history?view=calendar')}>Календарь</button></div>
          <div className="row gap4">
            <div className="week grow">
              {week.map((d, i) => <div key={d.date} className={'day' + (d.date === date ? ' today' : '') + (d.done ? ' done' : d.draft ? ' draft' : d.planned ? ' planned' : '')}
                aria-label={`${fmtDate(d.date)}${d.done ? ', тренировка выполнена' : d.planned ? ', запланирована' : ''}`}>
                <span>{WEEKDAYS_SHORT[(i + 1) % 7]}</span><b>{Number(d.date.slice(8))}</b><i/></div>)}
            </div>
            <Ring value={weekDone / goal} size={68}><span className="num" style={{fontSize: 22, fontWeight: 700}}>{weekDone}<span className="dim" style={{fontSize: 15}}>/{goal}</span></span></Ring>
          </div>
        </section>
      </div>

      <div>
        <section className="section" aria-label="Итоги за 7 дней">
          <div className="section-head"><h2 className="h2">За 7 дней</h2><button onClick={() => go('/progress')}>Прогресс</button></div>
          <div className="stats">
            <Stat value={vol} unit={volUnit} label="Тоннаж" delta={<Delta now={Math.round(stats.now.volume)} before={Math.round(stats.before.volume)} unit=" кг"/>}/>
            <Stat value={fmt(stats.now.sets)} label="Подходы" delta={<Delta now={stats.now.sets} before={stats.before.sets}/>}/>
            <Stat value={fmt(stats.now.minutes)} unit="мин" label="В зале" delta={<Delta now={stats.now.minutes} before={stats.before.minutes} unit=" мин"/>}/>
          </div>
        </section>

        {records.length > 0 && <section className="section">
          <div className="section-head"><h2 className="h2">Свежие рекорды</h2></div>
          <ul className="list">
            {records.map((r, i) => <li key={i}><Row onClick={() => go('/exercise/' + encodeURIComponent(r.exerciseId))}
              title={r.name} sub={`${RECORD_LABEL[r.kind]} · ${fmtAgo(r.date, date)}`}
              right={<span className="num gold" style={{fontSize: 22, fontWeight: 700, whiteSpace: 'nowrap'}}>{fmt(r.weight)} × {r.reps}</span>}/></li>)}
          </ul>
        </section>}

        {load.length > 0 && <section className="section">
          <div className="section-head"><h2 className="h2">Мышцы за неделю</h2><button onClick={() => go('/muscles')}>Карта нагрузки</button></div>
          <div className="panel tight">
            {load.map(m => <HBar key={m.name} label={m.name} value={m.sets} sub={m.extra} max={Math.max(...load.map(x => x.sets + x.extra))}/>)}
            <p className="caption mt2">Рабочие подходы. Серым — косвенная нагрузка от упражнений на другие группы.</p>
          </div>
        </section>}

        <section className="section">
          <div className="list">
            <Row icon="heart" title="Самочувствие" sub={checked ? 'Сегодня отмечено' : 'Отметь сон и энергию — 10 секунд'} onClick={() => setWellbeing(true)}/>
            <Row icon="target" title="Что проверить" sub="Плато, пропуски, где можно прибавить" onClick={() => go('/insights')}/>
          </div>
        </section>
      </div>
    </div>

    {chooser && <Chooser onClose={() => setChooser(false)} suggested={day?.id}/>}
    {wellbeing && <Wellbeing date={date} onClose={() => setWellbeing(false)}/>}
    {cancel && draft && <Confirm title="Отменить тренировку?" danger action="Отменить тренировку" onClose={() => setCancel(false)}
      text={`Записанные подходы (${setsDone(draft)}) будут удалены. Если хочешь сохранить сделанное — открой тренировку и заверши её.`}
      onConfirm={() => { stopRest(user.id); void deleteWorkout(store, draft.id) }}/>}
  </div>
}
