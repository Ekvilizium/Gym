// История тренировок: список по месяцам, календарь с планированием и корзина.
import {useMemo, useState} from 'react'
import {deleteWorkout, restoreWorkout, startWorkout} from '../data/actions'
import {setPref, useApp, usePlans, usePref} from '../data/hooks'
import {reminderFile, reminderIcs, validTime} from '../domain/ics'
import {minutes, setsDone, volume, weekStart, type Finished, type PersonalRecord} from '../domain/metrics'
import {weekdayOf, WEEKDAYS_SHORT} from '../domain/planning'
import {shiftDate, today, type Plan, type PlanDay, type Prefs} from '../domain/types'
import {Icon} from '../ui/icons'
import {Confirm, count, Empty, fmt, fmtAgo, fmtDate, fmtDateFull, fmtDuration, fmtVolume, Row, Seg, Sheet, Stat, toast} from '../ui/kit'
import {back, go, useRoute} from '../ui/router'
import Picker from '../workout/Picker'
import {useAnalytics} from './statsParts'

type View = 'list' | 'calendar'
type PlanFull = Plan & {id: string}
type Planned = {plan: string; day: string}
const PAGE = 30
const monthName = new Intl.DateTimeFormat('ru-RU', {month: 'long', year: 'numeric', timeZone: 'UTC'})
const monthTitle = (month: string) => monthName.format(new Date(month + '-01T00:00:00Z')).replace(/\s*г\.?$/, '')
const addMonth = (month: string, delta: number) => {
  const d = new Date(month + '-01T00:00:00Z')
  d.setUTCMonth(d.getUTCMonth() + delta)
  return d.toISOString().slice(0, 7)
}
const summary = (w: Finished) => [count(setsDone(w), 'подход', 'подхода', 'подходов'), minutes(w) ? fmtDuration(minutes(w)) : ''].filter(Boolean).join(' · ')

function Tonnage({workout, records}: {workout: Finished; records?: PersonalRecord[]}) {
  const [value, unit] = fmtVolume(volume(workout))
  return <span className="row gap2" style={{flex: 'none'}}>
    {!!records?.length && <span className="tag gold" title={records.map(r => r.name).join(', ')}><Icon name="trophy" size={14}/>{records.length > 1 ? records.length : 'рекорд'}</span>}
    <span className="stats-value">{value}<small>{unit}</small></span>
  </span>
}

// ── Список ─────────────────────────────────────────────────────────────────────────────
function ListView({finished, records, plans}: {finished: Finished[]; records: Map<string, PersonalRecord[]>; plans: PlanFull[]}) {
  const [filter, setFilter] = useState('')
  const [limit, setLimit] = useState(PAGE)
  const known = useMemo(() => new Set(plans.map(p => p.id)), [plans])
  const options = useMemo(() => {
    const used = new Set(finished.map(w => w.planId || ''))
    return {plans: plans.filter(p => used.has(p.id)), free: used.has(''), removed: [...used].some(id => id && !known.has(id))}
  }, [finished, plans, known])
  const list = useMemo(() => !filter ? finished : finished.filter(w =>
    filter === '-' ? !w.planId : filter === '?' ? !!w.planId && !known.has(w.planId) : w.planId === filter), [finished, filter, known])
  const months = useMemo(() => {
    const totals = new Map<string, {count: number; volume: number; minutes: number}>()
    for (const w of list) {
      const key = w.date.slice(0, 7), t = totals.get(key) || {count: 0, volume: 0, minutes: 0}
      t.count++; t.volume += volume(w); t.minutes += minutes(w)
      totals.set(key, t)
    }
    return totals
  }, [list])
  const all = useMemo(() => [...months.values()].reduce((t, m) => ({volume: t.volume + m.volume, minutes: t.minutes + m.minutes}), {volume: 0, minutes: 0}), [months])
  const groups = useMemo(() => {
    const out: {month: string; items: Finished[]}[] = []
    for (const w of list.slice(0, limit)) {
      const month = w.date.slice(0, 7)
      if (out.at(-1)?.month === month) out.at(-1)!.items.push(w); else out.push({month, items: [w]})
    }
    return out
  }, [list, limit])

  if (!finished.length) return <Empty icon="history" title="Здесь будет история" text="Каждая завершённая тренировка попадает сюда: с подходами, тоннажем и рекордами.">
    <button className="btn primary" onClick={() => go('/?start=1')}>Начать тренировку</button></Empty>
  const showFilter = options.plans.length + Number(options.free) + Number(options.removed) > 1
  const [vol, volUnit] = fmtVolume(all.volume)
  return <div className="stats-history">
    <aside>
      {showFilter && <label className="field" style={{marginBottom: 'var(--s5)'}}><span>Программа</span>
        <select className="select" value={filter} onChange={event => { setFilter(event.target.value); setLimit(PAGE) }}>
          <option value="">Все тренировки</option>
          {options.plans.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
          {options.free && <option value="-">Без программы</option>}
          {options.removed && <option value="?">Удалённые программы</option>}
        </select></label>}
      <div className="stats" aria-label="Итого по списку">
        <Stat value={fmt(list.length)} label="Тренировок"/>
        <Stat value={vol} unit={volUnit} label="Тоннаж"/>
        <Stat value={fmt(Math.round(all.minutes / 60))} unit="ч" label="В зале"/>
      </div>
    </aside>
    <div>
    {!list.length && <Empty icon="filter" title="Нет тренировок по этой программе" text="Выбери другую программу или покажи все тренировки."/>}
    {groups.map(({month, items}) => {
      const t = months.get(month)!
      return <section key={month} aria-label={monthTitle(month)}>
        <div className="stats-month">
          <h2 className="h2">{monthTitle(month)}</h2>
          <span className="caption">{[count(t.count, 'тренировка', 'тренировки', 'тренировок'), fmtVolume(t.volume).join(' '), t.minutes ? fmtDuration(t.minutes) : ''].filter(Boolean).join(' · ')}</span>
        </div>
        <ul className="list">
          {items.map(w => <li key={w.id}><Row title={w.name} sub={`${fmtDate(w.date)} · ${summary(w)}`}
            right={<Tonnage workout={w} records={records.get(w.id)}/>} onClick={() => go('/workout/' + w.id)}/></li>)}
        </ul>
      </section>
    })}
    {limit < list.length && <button className="btn quiet wide mt4" onClick={() => setLimit(limit + PAGE * 2)}>Показать ещё · осталось {fmt(list.length - limit)}</button>}
    </div>
  </div>
}

// ── Календарь ──────────────────────────────────────────────────────────────────────────
function DayPicker({title, action, plans, activeId, free, onPick, onFree, onClose}: {
  title: string; action: string; plans: PlanFull[]; activeId?: string; free?: boolean
  onPick: (plan: PlanFull, day: PlanDay) => void; onFree?: () => void; onClose: () => void
}) {
  const [planId, setPlanId] = useState(activeId)
  const plan = plans.find(p => p.id === planId) || plans[0]
  return <Sheet title={title} onClose={onClose}>
    {plans.length > 1 && <label className="field"><span>Программа</span>
      <select className="select" value={plan?.id} onChange={event => setPlanId(event.target.value)}>
        {plans.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>}
    {plan?.days.length ? <div className="list mt4">
      {plan.days.map(day => <Row key={day.id} title={day.name} chevron={false}
        sub={[day.focus, count(day.items.length, 'упражнение', 'упражнения', 'упражнений')].filter(Boolean).join(' · ')}
        right={<span className="tag action">{action}</span>} onClick={() => { onPick(plan, day); onClose() }}/>)}
    </div> : <Empty icon="plans" title={plan ? 'В программе нет дней' : 'Программ пока нет'} text="Собери свою программу или возьми готовый шаблон — тогда её дни можно будет ставить в календарь.">
      <button className="btn primary" onClick={() => { onClose(); go('/plans') }}>Открыть программы</button></Empty>}
    {free && onFree && <div className="list mt4"><Row icon="bolt" title="Свободная тренировка" sub="Без программы: упражнения добавляются по ходу" onClick={onFree}/></div>}
  </Sheet>
}

function Reminder({date, title, onClose}: {date: string; title: string; onClose: () => void}) {
  const [time, setTime] = useState(() => { try { return localStorage.getItem('gym.reminder.time') || '18:00' } catch { return '18:00' } })
  const save = () => {
    const text = reminderIcs(date, time, title)
    if (!text) { toast('Укажи время в формате часы:минуты, например 18:30.'); return }
    try { localStorage.setItem('gym.reminder.time', time) } catch { /* без запоминания */ }
    const url = URL.createObjectURL(new Blob([text], {type: 'text/calendar;charset=utf-8'}))
    const link = document.createElement('a')
    link.href = url; link.download = reminderFile(date)
    document.body.append(link); link.click(); link.remove()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
    toast('Файл напоминания сохранён. Открой его — событие добавится в календарь.')
    onClose()
  }
  return <Sheet title="Напоминание в календарь" onClose={onClose} footer={
    <button className="btn primary lg wide" disabled={!validTime(time)} onClick={save}><Icon name="download" size={20}/>Скачать файл .ics</button>}>
    <p className="muted small">{fmtDateFull(date)} · {title}. Событие на час с напоминанием за 30 минут до начала — файл открывается в календаре телефона или компьютера.</p>
    <label className="field mt4"><span>Время начала</span>
      <input className="input" type="time" value={time} onChange={event => setTime(event.target.value)}/></label>
  </Sheet>
}

function Move({date, title, onMove, onClose}: {date: string; title: string; onMove: (to: string) => void; onClose: () => void}) {
  const now = today()
  const [to, setTo] = useState(date > now ? shiftDate(date, 1) : now)
  const valid = /^\d{4}-\d{2}-\d{2}$/.test(to) && to >= now && to !== date
  return <Sheet title="Перенести тренировку" onClose={onClose} footer={
    <button className="btn primary lg wide" disabled={!valid} onClick={() => { onMove(to); onClose() }}>{valid ? `Перенести на ${fmtDate(to)}` : 'Выбери дату'}</button>}>
    <p className="muted small">{title} · сейчас стоит на {fmtDate(date)}.</p>
    <label className="field mt4"><span>Новая дата</span>
      <input className="input" type="date" min={now} value={to} onChange={event => setTo(event.target.value)}/></label>
    {to < now && <p className="caption mt2">Планировать можно на сегодня и будущие дни.</p>}
  </Sheet>
}

function CalendarView({workouts, finished, records, plans, initial}: {
  workouts: Finished[]; finished: Finished[]; records: Map<string, PersonalRecord[]>; plans: PlanFull[]; initial?: string
}) {
  const {store} = useApp()
  const training = usePref('training')
  const calendar = usePref('calendar')
  const now = today()
  const [selected, setSelected] = useState(initial && /^\d{4}-\d{2}-\d{2}$/.test(initial) ? initial : now)
  const [month, setMonth] = useState(selected.slice(0, 7))
  const [picker, setPicker] = useState<'start' | 'plan' | null>(null)
  const [free, setFree] = useState(false)
  const [menu, setMenu] = useState<Planned | null>(null)
  const [moving, setMoving] = useState<Planned | null>(null)
  const [reminder, setReminder] = useState<string | null>(null)
  const active = useMemo(() => plans.find(p => p.id === training.activePlan) || plans[0], [plans, training.activePlan])
  const planned: NonNullable<Prefs['calendar']['planned']> = calendar.planned || {}

  const byDate = useMemo(() => {
    const map = new Map<string, {done: Finished[]; drafts: Finished[]}>()
    const slot = (date: string) => { let s = map.get(date); if (!s) map.set(date, s = {done: [], drafts: []}); return s }
    for (const w of finished) slot(w.date).done.push(w)
    for (const w of workouts) if (!w.finished && !w.trashedAt) slot(w.date).drafts.push(w)
    return map
  }, [workouts, finished])
  const scheduled = (date: string) => date >= now && active ? active.days.filter(day => weekdayOf(day) === new Date(date + 'T00:00:00Z').getUTCDay()) : []
  const days = useMemo(() => {
    const first = month + '-01', last = shiftDate(addMonth(month, 1) + '-01', -1)
    const start = weekStart(first), length = Math.round((Date.parse(weekStart(last)) - Date.parse(start)) / 86400000) + 7
    return Array.from({length}, (_, i) => shiftDate(start, i))
  }, [month])
  const total = useMemo(() => {
    const t = {count: 0, volume: 0, minutes: 0, days: new Set<string>()}
    for (const w of finished) if (w.date.slice(0, 7) === month) { t.count++; t.volume += volume(w); t.minutes += minutes(w); t.days.add(w.date) }
    return t
  }, [finished, month])

  const label = (entry: Planned) => {
    const plan = plans.find(p => p.id === entry.plan), day = plan?.days.find(d => d.id === entry.day)
    return {plan, day, title: day?.name || 'День удалён из программы', sub: plan?.name || 'Программа удалена'}
  }
  const savePlanned = (next: NonNullable<Prefs['calendar']['planned']>) =>
    void setPref(store, 'calendar', {planned: Object.fromEntries(Object.entries(next).filter(([, list]) => list.length))})
  const without = (date: string, entry: Planned) => ({...planned, [date]: (planned[date] || []).filter(x => !(x.plan === entry.plan && x.day === entry.day))})
  const add = (base: typeof planned, date: string, entry: Planned) =>
    ({...base, [date]: [...(base[date] || []).filter(x => !(x.plan === entry.plan && x.day === entry.day)), entry]})
  const plan = (p: PlanFull, day: PlanDay) => {
    savePlanned(add(planned, selected, {plan: p.id, day: day.id}))
    toast(`Запланировано на ${fmtDate(selected)}: ${day.name}`)
  }
  const unplan = (entry: Planned) => {
    const before = planned
    savePlanned(without(selected, entry))
    toast('Снято с плана', 'Вернуть', () => savePlanned(before))
  }
  const move = (entry: Planned, to: string) => {
    savePlanned(add(without(selected, entry), to, entry))
    setSelected(to); setMonth(to.slice(0, 7))
    toast(`Перенесено на ${fmtDate(to)}`)
  }
  const canStart = () => {
    const draft = workouts.find(w => !w.finished && !w.trashedAt)
    if (draft) toast('Сначала заверши или отмени идущую тренировку.', 'Открыть', () => go('/live'))
    return !draft
  }
  const start = (p: PlanFull, day: PlanDay) => {
    if (selected > now || !canStart()) return
    startWorkout(store, {plan: p, days: [day], date: selected})
    go('/live')
  }
  const pick = (date: string) => { setSelected(date); if (date.slice(0, 7) !== month) setMonth(date.slice(0, 7)) }

  const slot = byDate.get(selected)
  const entries = planned[selected] || []
  const implicit = scheduled(selected).filter(day => !entries.some(e => e.plan === active!.id && e.day === day.id) && !slot?.done.some(w => w.planId === active!.id && w.dayId === day.id))
  const isDone = (entry: Planned) => !!slot?.done.some(w => w.planId === entry.plan && (!w.dayId || w.dayId === entry.day))
  const past = selected < now, future = selected > now
  const nothing = !slot?.done.length && !slot?.drafts.length && !entries.length && !implicit.length
  const [vol, volUnit] = fmtVolume(total.volume)

  return <div className="cols">
    <div>
      <section className="panel stats-cal" aria-label="Календарь">
        <div className="stats-cal-nav">
          <button className="icon-btn" aria-label="Предыдущий месяц" onClick={() => setMonth(addMonth(month, -1))}><Icon name="back"/></button>
          <h2 className="h2" aria-live="polite">{monthTitle(month)}</h2>
          <button className="icon-btn" aria-label="Следующий месяц" onClick={() => setMonth(addMonth(month, 1))}><Icon name="next"/></button>
        </div>
        <div className="month">
          {[1, 2, 3, 4, 5, 6, 0].map(d => <span key={d} className="wd">{WEEKDAYS_SHORT[d]}</span>)}
          {days.map(d => {
            const s = byDate.get(d)
            const state = s?.done.length ? 'done' : s?.drafts.length ? 'draft' : planned[d]?.length || scheduled(d).length ? 'planned' : ''
            return <button key={d} aria-pressed={selected === d} onClick={() => pick(d)}
              className={[d.slice(0, 7) !== month ? 'out' : '', d === now ? 'today' : '', state].filter(Boolean).join(' ')}
              aria-label={fmtDate(d) + (state === 'done' ? ', тренировка выполнена' : state === 'draft' ? ', незавершённая тренировка' : state === 'planned' ? ', запланировано' : '')}>
              {Number(d.slice(8))}<i/></button>
          })}
        </div>
        <div className="row-b mt4">
          <div className="stats-dots"><span><i className="done"/>выполнена</span><span><i className="draft"/>не завершена</span><span><i className="planned"/>в плане</span></div>
          {(selected !== now || month !== now.slice(0, 7)) && <button className="btn ghost sm" onClick={() => pick(now)}>Сегодня</button>}
        </div>
      </section>
      <section className="section" aria-label="Итоги месяца">
        <div className="stats">
          <Stat value={fmt(total.count)} label={`Тренировок · ${count(total.days.size, 'день', 'дня', 'дней')}`}/>
          <Stat value={vol} unit={volUnit} label="Тоннаж"/>
          <Stat value={total.minutes >= 600 ? fmt(Math.round(total.minutes / 6) / 10) : fmt(total.minutes)} unit={total.minutes >= 600 ? 'ч' : 'мин'} label="В зале"/>
        </div>
      </section>
    </div>

    <div><section className="section" aria-label="Выбранный день">
      <div className="section-head"><h2 className="h2 stats-cap">{fmtDateFull(selected)}</h2>
        <span className="caption">{selected === now ? 'сегодня' : past ? fmtAgo(selected, now) : ''}</span></div>
      {nothing ? <p className="muted">{past ? 'В этот день тренировок не было. Если забыл записать — тренировку можно внести задним числом.'
        : 'На этот день ничего не запланировано.'}</p> : <ul className="list">
        {slot?.done.map(w => <li key={w.id}><Row title={w.name} sub={summary(w)} right={<Tonnage workout={w} records={records.get(w.id)}/>} onClick={() => go('/workout/' + w.id)}/></li>)}
        {slot?.drafts.map(w => <li key={w.id}><Row title={w.name} sub={`Не завершена · ${count(setsDone(w), 'подход', 'подхода', 'подходов')}`}
          right={<span className="tag action">продолжить</span>} onClick={() => go('/live')}/></li>)}
        {entries.map(entry => {
          const {title, sub} = label(entry), done = isDone(entry)
          return <li key={entry.plan + entry.day} className="item">
            <span className="grow"><span className="item-title wrap" style={{display: 'block'}}>{title}</span>
              <span className="item-sub">{sub} · {done ? 'выполнено' : past ? 'пропущено' : 'в плане'}</span></span>
            {done ? <span className="tag good">сделано</span> : past && <span className="tag bad">пропуск</span>}
            <button className="icon-btn" aria-label={`Действия: ${title}`} onClick={() => setMenu(entry)}><Icon name="more"/></button>
          </li>
        })}
        {implicit.map(day => <li key={day.id}><Row title={day.name} sub={`${active!.name} · по расписанию программы`} chevron={false}
          right={selected === now ? <span className="tag action">начать</span> : <span className="tag">по расписанию</span>}
          onClick={selected === now ? () => start(active!, day) : undefined}/></li>)}
      </ul>}
      <div className="btn-row mt4">
        {!future && <button className="btn primary" onClick={() => setPicker('start')}><Icon name="play" size={20}/>{past ? 'Записать тренировку' : 'Начать тренировку'}</button>}
        {!past && <button className={'btn' + (future ? ' primary' : '')} onClick={() => setPicker('plan')}><Icon name="calendar" size={20}/>Запланировать</button>}
      </div>
      {past && <p className="caption mt2">Тренировка запишется на {fmtDate(selected)}.</p>}
    </section></div>

    {picker && !free && <DayPicker plans={plans} activeId={active?.id} onClose={() => setPicker(null)}
      title={picker === 'start' ? `Тренировка на ${fmtDate(selected)}` : `Запланировать на ${fmtDate(selected)}`}
      action={picker === 'start' ? 'начать' : 'в план'} onPick={picker === 'start' ? start : plan}
      free={picker === 'start'} onFree={() => { if (canStart()) setFree(true); else setPicker(null) }}/>}
    {free && <Picker title="С чего начнём?" multiple={false} onClose={() => { setFree(false); setPicker(null) }}
      onPick={([name]) => { startWorkout(store, {free: name, date: selected}); go('/live') }}/>}
    {menu && (() => {
      const {plan: p, day, title, sub} = label(menu)
      return <Sheet title={title} onClose={() => setMenu(null)}>
        <p className="muted small">{sub} · {fmtDate(selected)}</p>
        <div className="list mt4">
          {!future && p && day && !isDone(menu) && <Row icon="play" title={past ? 'Записать на этот день' : 'Начать тренировку'} onClick={() => { setMenu(null); start(p, day) }}/>}
          <Row icon="swap" title="Перенести на другую дату" onClick={() => { setMoving(menu); setMenu(null) }}/>
          {!past && <Row icon="download" title="Напоминание в календарь" sub="Файл .ics со временем и сигналом за 30 минут" onClick={() => { setReminder([sub, title].join(' · ')); setMenu(null) }}/>}
          <Row icon="trash" title="Снять с плана" chevron={false} onClick={() => { unplan(menu); setMenu(null) }}/>
        </div>
      </Sheet>
    })()}
    {moving && <Move date={selected} title={label(moving).title} onMove={to => move(moving, to)} onClose={() => setMoving(null)}/>}
    {reminder && <Reminder date={selected} title={reminder} onClose={() => setReminder(null)}/>}
  </div>
}

// ── Корзина ────────────────────────────────────────────────────────────────────────────
function Trash({items, onClose}: {items: Finished[]; onClose: () => void}) {
  const {store} = useApp()
  const [remove, setRemove] = useState<Finished | null>(null)
  const [clear, setClear] = useState(false)
  if (remove) return <Confirm title="Удалить навсегда?" danger action="Удалить навсегда" onClose={() => setRemove(null)}
    text={`«${remove.name}» от ${fmtDate(remove.date)} исчезнет со всех устройств. Восстановить её будет нельзя.`}
    onConfirm={() => { void deleteWorkout(store, remove.id); toast('Тренировка удалена навсегда') }}/>
  if (clear) return <Confirm title="Очистить корзину?" danger action={`Удалить ${count(items.length, 'тренировку', 'тренировки', 'тренировок')}`} onClose={() => setClear(false)}
    text="Все тренировки из корзины исчезнут со всех устройств. Восстановить их будет нельзя."
    onConfirm={() => { for (const w of items) void deleteWorkout(store, w.id); toast('Корзина очищена') }}/>
  return <Sheet title="Корзина" onClose={onClose} footer={items.length > 0 &&
    <button className="btn danger wide" onClick={() => setClear(true)}><Icon name="trash" size={20}/>Очистить корзину</button>}>
    {items.length ? <>
      <p className="muted small">Тренировки из корзины не участвуют в статистике. Их можно вернуть или удалить окончательно.</p>
      <ul className="list mt4" style={{background: 'var(--well)'}}>
        {items.map(w => <li key={w.id} className="item">
          <span className="grow"><span className="item-title wrap" style={{display: 'block'}}>{w.name}</span>
            <span className="item-sub">{fmtDate(w.date)} · {count(setsDone(w), 'подход', 'подхода', 'подходов')}{!w.finished && ' · не завершена'}</span></span>
          <button className="btn sm" onClick={() => { void restoreWorkout(store, w.id); toast(`«${w.name}» возвращена в историю`) }}><Icon name="undo" size={18}/>Вернуть</button>
          <button className="icon-btn" aria-label={`Удалить навсегда: ${w.name}, ${fmtDate(w.date)}`} onClick={() => setRemove(w)}><Icon name="trash"/></button>
        </li>)}
      </ul>
    </> : <Empty icon="trash" title="Корзина пуста" text="Сюда попадают тренировки, удалённые из истории. Удалить тренировку можно на её экране."/>}
  </Sheet>
}

export default function History() {
  const route = useRoute()
  const {workouts, finished, records} = useAnalytics()
  const plans = usePlans()
  const [trash, setTrash] = useState(false)
  const view: View = route.query.get('view') === 'calendar' ? 'calendar' : 'list'
  const trashed = useMemo(() => workouts.filter(w => w.trashedAt).sort((a, b) => (b.trashedAt || 0) - (a.trashedAt || 0)), [workouts])

  return <div className="page">
    <button className="back" onClick={() => back('/progress')}><Icon name="back" size={20}/>Прогресс</button>
    <header className="page-head">
      <h1 className="h1">История</h1>
      <div className="page-tools">
        <button className="btn quiet sm" onClick={() => setTrash(true)} aria-label={`Корзина, тренировок: ${trashed.length}`}>
          <Icon name="trash" size={20}/>Корзина{trashed.length > 0 && <span className="tag">{trashed.length}</span>}</button>
      </div>
    </header>
    <div style={{maxWidth: 360, marginBottom: 'var(--s5)'}}>
      <Seg label="Вид" value={view} onChange={next => go(next === 'calendar' ? '/history?view=calendar' : '/history', {replace: true})}
        options={[['list', 'Список'], ['calendar', 'Календарь']]}/>
    </div>
    {view === 'list'
      ? <ListView finished={finished} records={records} plans={plans}/>
      : <CalendarView workouts={workouts} finished={finished} records={records} plans={plans} initial={route.query.get('date') || undefined}/>}
    {trash && <Trash items={trashed} onClose={() => setTrash(false)}/>}
  </div>
}
