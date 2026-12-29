// Редактор программы: дни, упражнения, нагрузка, суперсеты и история версий.
// Правки копятся в черновике и попадают в дневник только по кнопке «Сохранить».
import {useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent as ReactPointerEvent} from 'react'
import {deletePlan, savePlan} from '../data/actions'
import {setPref, useApp, useList, usePlans, usePref, useRecord} from '../data/hooks'
import {lookup} from '../domain/exerciseDatabase'
import {timed, type Mode} from '../domain/exerciseMode'
import {clampSetting, clampSets, cleanPlan, copyPlan, describeLoad, linkedToNext, move, samePlan, tidySupersets, toggleLink} from '../domain/planEdit'
import {estimateMinutes, newItem, WEEKDAYS} from '../domain/planning'
import {today, uid, type Plan, type PlanDay, type PlanItem, type Strategy} from '../domain/types'
import {Icon} from '../ui/icons'
import {Confirm, count, Disclosure, Empty, fmtDate, haptic, NumberField, Row, Seg, Sheet, Switch, toast} from '../ui/kit'
import {back, go, setGuard, useRoute} from '../ui/router'
import Picker from '../workout/Picker'
import './PlanEditor.css'

const MODES: [Mode, string][] = [['strength', 'Вес и повторения'], ['body', 'Свой вес'], ['cardio', 'Кардио'], ['time', 'На время'], ['interval', 'Интервалы']]
const STRATEGIES: [Strategy, string, string][] = [
  ['weight', 'Повторы, затем вес', 'Сначала добираешь повторы до верха диапазона, потом приложение предложит прибавить вес.'],
  ['reps', 'Только повторы', 'Вес не растёт: подсказка держит прежний, прогресс — в повторах.'],
  ['manual', 'Вручную', 'Без подсказок веса для этого упражнения.'],
]
const WEEK_ORDER = [1, 2, 3, 4, 5, 6, 0]
const blankDay = (index: number): PlanDay => ({id: uid(), name: `День ${index + 1}`, items: []})
const total = (plan: Plan) => `${count(plan.days.length, 'день', 'дня', 'дней')} · ${count(plan.days.reduce((n, d) => n + d.items.length, 0), 'упражнение', 'упражнения', 'упражнений')}`

/** Настройки одного упражнения: как записывать, нагрузка и приоритет, суперсет. */
function LoadSheet({item, last, linked, rest, onChange, onLink, onRemove, onClose}: {
  item: PlanItem; last: boolean; linked: boolean; rest: number
  onChange: (values: Partial<PlanItem>) => void; onLink: () => void; onRemove: () => void; onClose: () => void
}) {
  const [picking, setPicking] = useState(false)
  const isTimed = timed(item)
  const strategy = item.strategy || 'weight'
  if (picking) return <Picker title="Предпочтительная замена" multiple={false} onClose={() => setPicking(false)} onPick={([name]) => onChange({alternate: name})}/>
  return <Sheet title={item.name} onClose={onClose} footer={<button className="btn primary wide" onClick={onClose}>Готово</button>}>
    <div className="col gap4">
      <label className="field"><span>Как записывать</span>
        <select className="select" value={item.mode || 'strength'} onChange={event => onChange({mode: event.target.value as Mode})}>
          {MODES.map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
      {isTimed && <NumberField label="Цель на подход, секунды" unit="с" decimal={false} value={item.seconds}
        onChange={value => onChange({seconds: value ? Math.min(36000, Math.round(value)) : undefined})}/>}

      <h3 className="h3 mt2">Нагрузка и приоритет</h3>
      <div><div className="label" style={{marginBottom: 6}}>Приоритет</div>
        <Seg label="Приоритет" value={item.priority || 0} onChange={value => onChange({priority: value || undefined})}
          options={[[0, 'нет'], [1, '1'], [2, '2'], [3, '3'], [4, '4'], [5, '5']]}/>
        <p className="caption mt2">Чем выше, тем дольше упражнение остаётся, когда тренировка сокращается под лимит времени.</p></div>
      <div className="row-b"><span><span className="item-title">Обязательно при сокращении</span>
        <span className="item-sub" style={{display: 'block'}}>Останется при любом лимите времени</span></span>
        <Switch label="Обязательно при сокращении" checked={!!item.required} onChange={value => onChange({required: value || undefined})}/></div>
      <div className="planeditor-grid">
        <NumberField label="Отдых" unit="с" decimal={false} value={item.rest} placeholder={`общий · ${rest}`} onChange={value => onChange({rest: clampSetting('rest', value)})}/>
        <NumberField label="Разминочные подходы" decimal={false} value={item.warmups} placeholder="нет" onChange={value => onChange({warmups: clampSetting('warmups', value) || undefined})}/>
        {!isTimed && <>
          <NumberField label="Целевой вес" unit="кг" decimal value={item.target} onChange={value => onChange({target: clampSetting('target', value) || undefined})}/>
          <NumberField label="Шаг веса" unit="кг" decimal value={item.step} placeholder="авто" onChange={value => onChange({step: clampSetting('step', value) || undefined})}/>
          <NumberField label="Запас повторов, не меньше" decimal={false} value={item.reserve} placeholder="не учитывать" onChange={value => onChange({reserve: clampSetting('reserve', value) || undefined})}/>
        </>}
      </div>
      {!isTimed && <>
        <label className="field"><span>Прогрессия</span>
          <select className="select" value={strategy} onChange={event => onChange({strategy: event.target.value === 'weight' ? undefined : event.target.value as Strategy})}>
            {STRATEGIES.map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
        <p className="caption" style={{marginTop: -8}}>{STRATEGIES.find(([key]) => key === strategy)?.[2]}
          {item.reserve ? ` Вес предлагается, только если в каждом рабочем подходе оставался запас от ${item.reserve}.` : ''}</p>
      </>}
      <div className="list" style={{background: 'var(--well)'}}>
        <Row icon="swap" title="Предпочтительная замена" sub={item.alternate || 'Не выбрана — замены подбираются автоматически'} onClick={() => setPicking(true)}/>
        {item.alternate && <Row icon="close" title="Убрать замену" chevron={false} onClick={() => onChange({alternate: undefined})}/>}
      </div>

      <h3 className="h3 mt2">Суперсет</h3>
      <div className="row-b"><span><span className="item-title">Связать со следующим упражнением</span>
        <span className="item-sub" style={{display: 'block'}}>{last ? 'Это последнее упражнение дня — связывать не с чем' : 'Подходы чередуются, отдых — после пары'}</span></span>
        <button className="switch" role="switch" aria-checked={linked} aria-label="Суперсет со следующим упражнением" disabled={last} style={last ? {opacity: .45} : undefined} onClick={onLink}/></div>

      <button className="btn danger wide mt2" onClick={() => { onRemove(); onClose() }}><Icon name="trash" size={20}/>Убрать из дня</button>
    </div>
  </Sheet>
}

function DayPanel({day, index, days, rest, current, onDay, onItems, onMoveDay, onRemoveDay, onLoad, announce}: {
  day: PlanDay; index: number; days: PlanDay[]; rest: number; current: boolean
  onDay: (values: Partial<PlanDay>) => void; onItems: (change: (items: PlanItem[]) => PlanItem[]) => void
  onMoveDay: (delta: number) => void; onRemoveDay: () => void; onLoad: (itemId: string) => void; announce: (text: string) => void
}) {
  const list = useRef<HTMLOListElement>(null)
  const [dragging, setDragging] = useState<string | null>(null)
  const [picker, setPicker] = useState(false)
  const clash = day.weekday != null && days.some(other => other.id !== day.id && other.weekday === day.weekday)

  const step = (from: number, delta: number) => {
    const to = from + delta
    if (to < 0 || to >= day.items.length) return
    onItems(items => tidySupersets(move(items, from, to)))
    announce(`«${day.items[from].name}»: место ${to + 1} из ${day.items.length}`)
  }
  const remove = (item: PlanItem) => {
    const snapshot = day.items
    onItems(items => tidySupersets(items.filter(x => x.id !== item.id)))
    toast(`«${item.name}» убрано из дня`, 'Вернуть', () => onItems(() => snapshot))
  }
  // Перетаскивание за ручку. Слушаем окно, а не захватываем указатель: при перестановке React переносит
  // строку в DOM, и захват на ней теряется. Порядок меняется сразу, суперсеты выравниваются при отпускании.
  const change = useRef(onItems)
  change.current = onItems
  useEffect(() => {
    if (!dragging) return
    const follow = (event: PointerEvent) => {
      if (!list.current) return
      const rows = [...list.current.children] as HTMLElement[]
      const from = rows.findIndex(row => row.dataset.item === dragging)
      if (from < 0) return
      let to = 0
      rows.forEach((row, i) => {
        if (i === from) return
        const box = row.getBoundingClientRect()
        if (event.clientY > box.top + box.height / 2) to++
      })
      if (to !== from) change.current(items => {
        const at = items.findIndex(x => x.id === dragging)
        return at < 0 || at === to ? items : move(items, at, to)
      })
    }
    const end = () => { setDragging(null); change.current(tidySupersets) }
    window.addEventListener('pointermove', follow)
    window.addEventListener('pointerup', end)
    window.addEventListener('pointercancel', end)
    return () => { window.removeEventListener('pointermove', follow); window.removeEventListener('pointerup', end); window.removeEventListener('pointercancel', end) }
  }, [dragging])
  const drag = {
    onPointerDown: (event: ReactPointerEvent<HTMLButtonElement>, id: string) => {
      if (event.button > 0) return
      if (event.pointerType === 'mouse') event.preventDefault()   // без выделения текста при протаскивании мышью
      setDragging(id); haptic(8)
    },
    onKeyDown: (event: KeyboardEvent<HTMLButtonElement>, i: number) => {
      if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return
      event.preventDefault()
      step(i, event.key === 'ArrowUp' ? -1 : 1)
    },
  }

  return <section className={'panel tight planeditor-day' + (current ? '' : ' off')} aria-label={`День ${index + 1}: ${day.name}`}>
    <div className="row-b">
      <div><h2 className="h3">День {index + 1}</h2>
        <p className="caption">{day.items.length ? `${count(day.items.length, 'упражнение', 'упражнения', 'упражнений')} · ~${estimateMinutes(day.items, rest)} мин` : 'Пока без упражнений'}</p></div>
      <div className="row" style={{gap: 0}}>
        <button className="icon-btn" disabled={index === 0} onClick={() => onMoveDay(-1)} aria-label="Сдвинуть день раньше"><Icon name="back"/></button>
        <button className="icon-btn" disabled={index === days.length - 1} onClick={() => onMoveDay(1)} aria-label="Сдвинуть день позже"><Icon name="next"/></button>
        <button className="icon-btn" onClick={onRemoveDay} aria-label={`Удалить день «${day.name}»`}><Icon name="trash"/></button>
      </div>
    </div>
    <div className="planeditor-day-fields">
      <label className="field"><span>Название дня</span>
        <input className="input" value={day.name} maxLength={60} placeholder={`День ${index + 1}`} onChange={event => onDay({name: event.target.value})}/></label>
      <label className="field"><span>Акцент</span>
        <input className="input" value={day.focus || ''} maxLength={80} placeholder="Грудь и трицепс" onChange={event => onDay({focus: event.target.value})}/></label>
      <label className="field"><span>День недели</span>
        <select className="select" value={day.weekday ?? -1} onChange={event => onDay({weekday: Number(event.target.value) < 0 ? undefined : Number(event.target.value)})}>
          <option value={-1}>Без привязки</option>
          {WEEK_ORDER.map(w => <option key={w} value={w}>{WEEKDAYS[w]}</option>)}</select></label>
    </div>
    {clash && <p className="caption mt2">На {WEEKDAYS[day.weekday!].toLowerCase()} назначен ещё один день программы — предлагаться будет первый из них.</p>}

    {day.items.length > 0 && <ol className="planeditor-items" ref={list}>
      {day.items.map((item, i) => {
        const isTimed = timed(item), linked = linkedToNext(day.items, i)
        const info = [lookup(item.name)?.primary, ...describeLoad(item)].filter(Boolean).join(' · ')
        return <li key={item.id} data-item={item.id}
          className={'planeditor-item' + (dragging === item.id ? ' dragging' : '') + (item.superset ? ' in-superset' : '') + (linked ? ' linked' : '')}>
          <div className="row" style={{gap: 4}}>
            <button className="icon-btn handle-drag" aria-label={`Переместить «${item.name}». Перетащи или нажимай стрелки вверх и вниз`}
              onPointerDown={event => drag.onPointerDown(event, item.id)} onKeyDown={event => drag.onKeyDown(event, i)}><Icon name="drag"/></button>
            <span className="grow"><span className="item-title wrap" style={{display: 'block'}}>{item.name}</span>
              {info && <span className="item-sub" style={{display: 'block'}}>{info}</span>}</span>
            <button className="icon-btn" onClick={() => onLoad(item.id)} aria-label={`Нагрузка и приоритет: ${item.name}`}><Icon name="settings"/></button>
            <button className="icon-btn" onClick={() => remove(item)} aria-label={`Убрать «${item.name}» из дня`}><Icon name="trash"/></button>
          </div>
          <div className="planeditor-fields">
            <NumberField label="Подходы" decimal={false} value={item.sets} onChange={value => onItems(items => items.map(x => x.id === item.id ? {...x, sets: clampSets(value)} : x))}/>
            {isTimed
              ? <NumberField label="Цель, секунды" unit="с" decimal={false} value={item.seconds}
                onChange={value => onItems(items => items.map(x => x.id === item.id ? {...x, seconds: value ? Math.min(36000, Math.round(value)) : undefined} : x))}/>
              : <label className="field"><span>Повторы</span>
                <input className="input" value={item.reps} maxLength={20} placeholder="8–12" autoComplete="off"
                  onChange={event => onItems(items => items.map(x => x.id === item.id ? {...x, reps: event.target.value} : x))}/></label>}
            <button className="icon-btn solid" disabled={i === 0} onClick={() => step(i, -1)} aria-label={`Поднять «${item.name}» выше`}><Icon name="up"/></button>
            <button className="icon-btn solid" disabled={i === day.items.length - 1} onClick={() => step(i, 1)} aria-label={`Опустить «${item.name}» ниже`}><Icon name="down"/></button>
          </div>
          {linked && <div className="planeditor-link">
            <span className="row gap2"><Icon name="link" size={18}/>Суперсет со следующим</span>
            <button onClick={() => onItems(items => toggleLink(items, i))} aria-label={`Разъединить суперсет: «${item.name}» и «${day.items[i + 1].name}»`}>Разъединить</button>
          </div>}
        </li>
      })}
    </ol>}
    <button className="btn wide mt4" onClick={() => setPicker(true)}><Icon name="plus" size={20}/>Добавить упражнения</button>
    {picker && <Picker title={`Упражнения · ${day.name || 'день ' + (index + 1)}`} action="Добавить" onClose={() => setPicker(false)}
      onPick={names => onItems(items => [...items, ...names.map(name => newItem(name))])}/>}
  </section>
}

function Versions({id}: {id: string}) {
  const {store} = useApp()
  const all = useList('plan')
  const versions = useMemo(() => all.filter(p => p.data.versionOf === id).sort((a, b) => (b.data.archivedAt || 0) - (a.data.archivedAt || 0)), [all, id])
  const restore = (version: Plan) => {
    const copyId = uid()
    void savePlan(store, copyId, copyPlan(version, `${version.name} · версия ${version.revision || 1}`))
    toast('Версия восстановлена отдельной программой', 'Открыть', () => go('/plans/' + copyId))
  }
  return <Disclosure title="История версий" sub={versions.length ? `${count(versions.length, 'прежняя версия', 'прежние версии', 'прежних версий')} · хранится до 12` : 'Появится после первого сохранения изменений в днях'}>
    {versions.length ? <ul className="plain-list">
      {versions.map(({id: versionId, data}) => <li key={versionId} className="row-b">
        <span className="grow"><span className="item-title" style={{display: 'block'}}>Версия {data.revision || 1}{data.archivedAt ? ` · до ${fmtDate(today(new Date(data.archivedAt)))}` : ''}</span>
          <span className="item-sub wrap" style={{display: 'block'}}>{data.name} · {total(data)}</span></span>
        <button className="btn sm" style={{flex: 'none'}} onClick={() => restore(data)}>Восстановить как копию</button>
      </li>)}
    </ul> : <p className="caption">Каждый раз, когда ты сохраняешь изменения в днях или упражнениях, прежний вариант программы остаётся здесь. Его можно вернуть отдельной копией.</p>}
  </Disclosure>
}

function readDraft(key: string): Plan | undefined {
  try {
    const saved = JSON.parse(sessionStorage.getItem(key) || 'null')
    return saved && typeof saved.name === 'string' && Array.isArray(saved.days) ? saved as Plan : undefined
  } catch { return undefined }
}

function Editor({id, slot, stored, copyOf}: {id: string; slot: string; stored?: Plan; copyOf?: Plan}) {
  const {store, user} = useApp()
  const plans = usePlans()
  const training = usePref('training')
  const isNew = id === 'new'
  const rest = training.rest ?? 90
  const key = `gym4:plan-draft:${user.id}:${slot}`
  const [base, setBase] = useState<Plan>(() => stored || (copyOf ? copyPlan(copyOf, `${copyOf.name} · копия`) : {name: '', days: [blankDay(0)]}))
  const [restored, setRestored] = useState(() => !!readDraft(key))
  const [draft, setDraft] = useState<Plan>(() => readDraft(key) || base)
  const [current, setCurrent] = useState(draft.days[0]?.id)
  const [load, setLoad] = useState<{day: string; item: string} | null>(null)
  const [leave, setLeave] = useState<string | null>(null)
  const [remove, setRemove] = useState(false)
  const [dropDay, setDropDay] = useState<string | null>(null)
  const [foreign, setForeign] = useState(false)
  const [spoken, setSpoken] = useState('')
  const gone = useRef(false)

  const dirty = !samePlan(draft, base)
  const activeId = plans.find(p => p.id === training.activePlan)?.id ?? plans[0]?.id
  const shown = draft.days.find(d => d.id === current) || draft.days[0]

  // Программа изменилась в дневнике (сохранение, синхронизация с другого устройства).
  useEffect(() => {
    if (isNew || !stored || stored === base) return
    if (!dirty) { setBase(stored); setDraft(stored); setForeign(false) }
    else if (!samePlan(stored, base)) setForeign(true)
  }, [stored])   // eslint-disable-line react-hooks/exhaustive-deps

  // Черновик переживает случайный уход с экрана и перезагрузку вкладки.
  useEffect(() => {
    if (gone.current) return
    try { if (dirty) sessionStorage.setItem(key, JSON.stringify(draft)); else sessionStorage.removeItem(key) } catch { /* без черновика */ }
  }, [draft, dirty, key])

  // Системная кнопка «Назад» и закрытие вкладки при несохранённых правках.
  useEffect(() => {
    if (!dirty) return
    const here = location.hash
    const pop = () => {
      if (location.hash === here || gone.current) return
      const target = location.hash.replace(/^#/, '') || '/'
      history.pushState(null, '', here)
      setLeave(target)
    }
    const unload = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = '' }
    // Переходы внутри приложения (нижняя панель, рейка): спрашиваем, прежде чем уйти.
    setGuard(path => { if (gone.current) return true; setLeave(path); return false })
    window.addEventListener('popstate', pop)
    window.addEventListener('beforeunload', unload)
    return () => { setGuard(null); window.removeEventListener('popstate', pop); window.removeEventListener('beforeunload', unload) }
  }, [dirty])

  const exit = (to: string) => {
    gone.current = true
    try { sessionStorage.removeItem(key) } catch { /* не критично */ }
    go(to, {replace: isNew})
  }
  const save = (then?: string) => {
    const clean = cleanPlan(draft)
    if (!clean.days.length) { toast('Добавь хотя бы один день — без дней программу не начать'); return }
    if (isNew) {
      const created = uid()
      void savePlan(store, created, clean)
      const first = !plans.length
      if (first) void setPref(store, 'training', {activePlan: created})
      if (first) toast('Программа сохранена и выбрана активной')
      else toast('Программа сохранена', 'Сделать активной', () => void setPref(store, 'training', {activePlan: created}))
      exit(then || '/plans/' + created)
      return
    }
    void savePlan(store, id, clean)
    setBase(clean); setDraft(clean); setRestored(false); setForeign(false)
    toast(samePlan({...clean, name: ''}, {...base, name: ''}) ? 'Название сохранено' : 'Программа сохранена. Прежняя версия — в истории версий')
    if (then) exit(then)
  }
  const discard = () => { setDraft(base); setRestored(false); setForeign(false) }

  const patch = (values: Partial<Plan>) => setDraft(plan => ({...plan, ...values}))
  const patchDay = (dayId: string, change: (day: PlanDay) => PlanDay) =>
    setDraft(plan => ({...plan, days: plan.days.map(day => day.id === dayId ? change(day) : day)}))
  const patchItems = (dayId: string, change: (items: PlanItem[]) => PlanItem[]) =>
    patchDay(dayId, day => { const items = change(day.items); return items === day.items ? day : {...day, items} })
  const addDay = () => {
    if (draft.days.length >= 14) { toast('В программе может быть до 14 дней'); return }
    const day = blankDay(draft.days.length)
    patch({days: [...draft.days, day]}); setCurrent(day.id)
  }
  const removeDay = (dayId: string) => {
    const snapshot = draft.days, index = snapshot.findIndex(d => d.id === dayId)
    patch({days: snapshot.filter(d => d.id !== dayId)})
    setCurrent(snapshot[index + 1]?.id || snapshot[index - 1]?.id)
    toast('День удалён', 'Вернуть', () => { setDraft(plan => ({...plan, days: snapshot})); setCurrent(dayId) })
  }

  const loadDay = load && draft.days.find(d => d.id === load.day)
  const loadIndex = loadDay ? loadDay.items.findIndex(x => x.id === load!.item) : -1
  const loadItem = loadDay?.items[loadIndex]
  const dropping = draft.days.find(d => d.id === dropDay)

  return <div className="page">
    <button className="back" onClick={() => dirty ? setLeave('/plans') : back('/plans')}><Icon name="back" size={20}/>Программы</button>
    <header className="page-head">
      <div className="grow"><h1 className="h1 wrap">{isNew ? (copyOf ? 'Копия программы' : 'Новая программа') : base.name}</h1>
        <p className="caption">{total(draft)}{!isNew && id === activeId ? ' · активная' : ''}</p></div>
      <div className="page-tools"><button className="btn primary" disabled={!dirty && !isNew} onClick={() => save()}><Icon name="check" size={20}/>Сохранить</button></div>
    </header>

    {restored && dirty && <div className="banner info" role="status"><Icon name="info" size={20}/>
      <span className="grow">Восстановлены несохранённые правки из прошлого раза. Сохрани программу или отмени их.</span></div>}
    {foreign && <div className="banner mt2" role="status"><Icon name="warn" size={20}/>
      <span className="grow">Программа изменилась на другом устройстве. Если сохранить, останется твой вариант, а тот попадёт в историю версий.</span></div>}

    <div className="planeditor-head mt4">
      <label className="field"><span>Название программы</span>
        <input className="input" value={draft.name} maxLength={80} placeholder="Моя программа" onChange={event => patch({name: event.target.value})}/></label>
    </div>

    <section className="section" aria-label="Дни программы">
      <div className="section-head"><h2 className="h2">Дни</h2></div>
      <div className="chips planeditor-tabs" role="group" aria-label="День программы">
        {draft.days.map((day, i) => <button key={day.id} className="chip" aria-pressed={day.id === shown?.id} onClick={() => setCurrent(day.id)}>{day.name.trim() || `День ${i + 1}`}</button>)}
        <button className="chip" onClick={addDay}><Icon name="plus" size={16}/>День</button>
      </div>
      {draft.days.length ? <div className="planeditor-days">
        {draft.days.map((day, i) => <DayPanel key={day.id} day={day} index={i} days={draft.days} rest={rest} current={day.id === shown?.id} announce={setSpoken}
          onDay={values => patchDay(day.id, d => ({...d, ...values}))} onItems={change => patchItems(day.id, change)}
          onMoveDay={delta => patch({days: move(draft.days, i, i + delta)})}
          onRemoveDay={() => day.items.length ? setDropDay(day.id) : removeDay(day.id)}
          onLoad={item => setLoad({day: day.id, item})}/>)}
        <button className="planeditor-add tile" onClick={addDay}><Icon name="plus" size={20}/>Добавить день</button>
      </div> : <div className="panel"><Empty icon="calendar" title="В программе нет дней" text="День — это одна тренировка: набор упражнений с подходами и повторами.">
        <button className="btn primary" onClick={addDay}><Icon name="plus" size={20}/>Добавить день</button></Empty></div>}
      <p className="caption mt4">Длительность — ориентир: считается по числу подходов и отдыху ({rest} с, если у упражнения не задан свой).</p>
    </section>

    {!isNew && <section className="section narrow" aria-label="Программа">
      <div className="panel tight"><Versions id={id}/></div>
      <div className="list mt4">
        {id !== activeId && <Row icon="check" title="Сделать активной" sub="Будет предлагаться на экране «Сегодня»" chevron={false}
          onClick={() => { void setPref(store, 'training', {activePlan: id}); toast('Программа выбрана активной') }}/>}
        <Row icon="copy" title="Дублировать программу" sub={dirty ? 'Копируется сохранённый вариант, без текущих правок' : undefined}
          onClick={() => dirty ? setLeave('/plans/new?copy=' + encodeURIComponent(id)) : go('/plans/new?copy=' + encodeURIComponent(id))}/>
        <Row icon="trash" title="Удалить программу" sub="История тренировок сохранится" chevron={false} onClick={() => setRemove(true)}/>
      </div>
    </section>}

    {(dirty || isNew) && <div className="planeditor-bar" role="region" aria-label="Сохранение программы">
      <span className="grow">{dirty ? 'Есть несохранённые изменения' : 'Программа ещё не сохранена'}</span>
      {dirty && (!isNew || restored) && <button className="btn sm quiet" onClick={discard}>Отменить</button>}
      <button className="btn sm primary" onClick={() => save()}>Сохранить</button>
    </div>}
    <div className="sr" aria-live="polite">{spoken}</div>

    {load && loadDay && loadItem && <LoadSheet item={loadItem} rest={rest} last={loadIndex === loadDay.items.length - 1} linked={linkedToNext(loadDay.items, loadIndex)}
      onClose={() => setLoad(null)}
      onChange={values => patchItems(loadDay.id, items => items.map(x => x.id === loadItem.id ? {...x, ...values} : x))}
      onLink={() => patchItems(loadDay.id, items => toggleLink(items, loadIndex))}
      onRemove={() => {
        const snapshot = loadDay.items
        patchItems(loadDay.id, items => tidySupersets(items.filter(x => x.id !== loadItem.id)))
        toast(`«${loadItem.name}» убрано из дня`, 'Вернуть', () => patchItems(loadDay.id, () => snapshot))
      }}/>}
    {dropping && <Confirm title="Удалить день?" danger action="Удалить день" onClose={() => setDropDay(null)}
      text={`«${dropping.name}» и ${count(dropping.items.length, 'упражнение', 'упражнения', 'упражнений')} в нём будут убраны из программы. Изменение вступит в силу после сохранения.`}
      onConfirm={() => removeDay(dropping.id)}/>}
    {remove && <Confirm title="Удалить программу?" danger action="Удалить программу" onClose={() => setRemove(false)}
      text={`«${base.name}» и её прежние версии будут удалены. Тренировки по ней останутся в истории и в статистике.`}
      onConfirm={() => { void deletePlan(store, id); toast('Программа удалена'); exit('/plans') }}/>}
    {leave && <Sheet title="Сохранить изменения?" onClose={() => setLeave(null)} footer={
      <div className="col gap2">
        <button className="btn primary wide" onClick={() => { setLeave(null); save(leave) }}>Сохранить и выйти</button>
        <div className="btn-row">
          <button className="btn" onClick={() => setLeave(null)}>Остаться</button>
          <button className="btn danger" onClick={() => exit(leave)}>Не сохранять</button>
        </div>
      </div>}>
      <p className="muted">В программе есть правки, которые ещё не сохранены. Без сохранения они пропадут.</p>
    </Sheet>}
  </div>
}

export default function PlanEditor({id = 'new'}: {id?: string}) {
  const route = useRoute()
  const isNew = id === 'new'
  const copy = isNew ? route.query.get('copy') || '' : ''
  const record = useRecord('plan', isNew ? copy || undefined : id)
  const stored = record && !record.versionOf ? record : undefined
  if (!isNew && !stored) return <div className="page">
    <button className="back" onClick={() => back('/plans')}><Icon name="back" size={20}/>Программы</button>
    <Empty icon="plans" title="Программа не найдена" text="Возможно, она удалена на другом устройстве.">
      <button className="btn primary" onClick={() => go('/plans', {replace: true})}>К списку программ</button></Empty>
  </div>
  return <Editor key={id + ':' + copy} id={id} slot={id + (copy ? ':' + copy : '')} stored={isNew ? undefined : stored} copyOf={isNew ? stored : undefined}/>
}
