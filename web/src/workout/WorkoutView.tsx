// Журнал тренировки. Один экран в трёх ролях: обзор идущей тренировки (таблицы подходов),
// детали завершённой (с правкой по кнопке «Изменить») и итог сразу после завершения (?done=1).
import {memo, useCallback, useEffect, useMemo, useState} from 'react'
import {addExercise, addSet, deleteWorkout, editWorkout, finishWorkout, logSet, prefill, previousItem, restoreWorkout,
  swapExercise, trashWorkout, unlogSet} from '../data/actions'
import {useApp, usePref, useRecord, useWorkouts} from '../data/hooks'
import {stopRest} from '../data/rest'
import {modeOf, timed} from '../domain/exerciseMode'
import {assisted, bestSet, finishedOnly, isWork, minutes, recordsIn, setsDone, setsTotal, volume, type Finished, type PersonalRecord} from '../domain/metrics'
import {advice, currentGym, nextStep, phase} from '../domain/planning'
import {today, uid, type SetEntry, type SetKind, type Workout, type WorkoutItem} from '../domain/types'
import {linkNext, monthGrid, moveItem, previousSame, repeatItems, resume, shiftMonth, supersetLabels, unlink, type SupersetLabel} from '../domain/workoutEdit'
import {Icon} from '../ui/icons'
import {Confirm, count, Delta, Empty, fmt, fmt0, fmtClock, fmtDate, fmtDateFull, fmtDuration, fmtVolume, haptic, Numpad, plural, Row, Seg, Sheet, Stat, toast} from '../ui/kit'
import {back, go, useRoute} from '../ui/router'
import {HistorySheet, setLabel, TechniqueSheet, TextSheet} from './Live'
import Picker from './Picker'
import {renderShareCard, shareOrDownload} from './shareCard'
import './WorkoutView.css'

type Field = 'weight' | 'reps' | 'seconds' | 'distance'
type Open = null
  | {t: 'num'; i: number; s: number; field: Field}
  | {t: 'set'; i: number; s: number}
  | {t: 'menu' | 'replace' | 'note' | 'history' | 'technique' | 'rest'; i: number}
  | {t: 'add' | 'date' | 'name' | 'wnote' | 'finish' | 'cancel' | 'purge'}

const KIND_OPTIONS = [['work', 'Рабочий'], ['warmup', 'Разминка'], ['drop', 'Дроп-сет'], ['failure', 'До отказа']] as const
const KIND_NOTE: Record<SetKind, string> = {
  work: 'Идёт в тоннаж, рекорды и подсказки веса.', warmup: 'Не учитывается в тоннаже и рекордах.',
  drop: 'Сразу после рабочего, с меньшим весом. В тоннаж идёт, в рекорды — нет.', failure: 'Рабочий подход до отказа.',
}
const KIND_SHORT: Record<SetKind, string> = {work: '', warmup: 'разм.', drop: 'дроп', failure: 'отказ'}
const RECORD_LABEL: Record<PersonalRecord['kind'], string> = {weight: 'Рекорд веса', e1rm: 'Рекорд силы', reps: 'Рекорд повторов', volume: 'Рекорд объёма'}
const PLATES = ['var(--plate-25)', 'var(--plate-20)', 'var(--plate-15)', 'var(--plate-10)']
const monthTitle = new Intl.DateTimeFormat('ru-RU', {month: 'long', year: 'numeric', timeZone: 'UTC'})
const rirText = (rir: number) => (rir >= 4 ? '4+' : String(rir))
const blank = (set: SetEntry) => set.weight == null && set.reps == null && set.seconds == null

/** Сравнение тоннажа с прошлой такой же тренировкой одной строкой. */
function deltaText(now: number, before: number | undefined) {
  if (!before || !now) return ''
  const diff = Math.round(now - before)
  return diff === 0 ? 'как в прошлый раз' : `${diff > 0 ? '+' : '−'}${fmt0(Math.abs(diff))} кг к прошлому разу`
}

// ── Одно упражнение с таблицей подходов ────────────────────────────────────────────────
const ExerciseCard = memo(function ExerciseCard({workoutId, item, index, editable, hints, label, previous, current, onOpen}: {
  workoutId: string; item: WorkoutItem; index: number; editable: boolean; hints: boolean
  label?: SupersetLabel; previous?: WorkoutItem; current?: number; onOpen: (open: Open) => void
}) {
  const {store} = useApp()
  const training = usePref('training')
  const gym = currentGym(usePref('gyms'))
  const isTimed = timed(item), mode = modeOf(item)
  const tip = hints && previous ? advice(previous, training, gym, item) : null
  const past = hints && previous ? previous.sets.filter(isWork).slice(0, 4).map(set => setLabel(previous, set)).join(', ') : ''

  const tick = (n: number) => {
    const set = item.sets[n]
    if (set.done) { unlogSet(store, workoutId, index, n); return }
    const base = prefill(item, n, previous)
    const values: Partial<SetEntry> = isTimed ? {seconds: set.seconds ?? base.seconds ?? 0}
      : {weight: set.weight ?? base.weight ?? 0, reps: set.reps ?? base.reps ?? 0}
    if (isTimed ? !(values.seconds! > 0) : !(values.reps! > 0)) { toast(isTimed ? 'Сначала укажи время подхода' : 'Сначала укажи число повторений'); return }
    haptic(10)
    logSet(store, workoutId, index, n, values)
  }
  const cell = (n: number, field: Field, text: string, ghost: boolean, name: string) => <td className="v">
    {editable
      ? <button className={ghost ? 'ghost' : ''} onClick={() => onOpen({t: 'num', i: index, s: n, field})} aria-label={`Подход ${n + 1}, ${name}: ${ghost ? 'не указано' : text}. Изменить`}>{text}</button>
      : text}
  </td>

  return <section className={'panel tight wv-ex' + (label ? ' wv-pair' : '')} aria-label={item.name}>
    <div className="row" style={{alignItems: 'flex-start'}}>
      <div className="grow">
        {label && <span className="tag action">Суперсет {label.group} · {label.letter}</span>}
        <h3 className="h3 wrap">{index + 1}. {item.name}</h3>
        {(past || tip) && <p className="caption">{past ? `Прошлый раз: ${past}` : ''}{past && tip ? ' · ' : ''}{tip ? `${tip.increase ? 'попробуй' : 'держи'} ${fmt(tip.weight)} кг` : ''}</p>}
        {label && label.letter === 'А' && <p className="caption">Раунд: по подходу из каждого упражнения связки подряд, отдых — после раунда.</p>}
      </div>
      <button className="icon-btn" onClick={() => onOpen({t: 'menu', i: index})} aria-label={`Действия: ${item.name}`}><Icon name="more"/></button>
    </div>
    {item.note && <p className="well small wrap wv-note">{item.note}</p>}

    {item.sets.length > 0 && <table className="sets">
      <thead><tr>
        <th scope="col">{label ? 'Раунд' : '№'}</th>
        {isTimed ? <><th scope="col">Время</th><th scope="col">{mode === 'cardio' ? 'Дистанция' : ''}</th></>
          : <><th scope="col">{assisted(item.name) ? 'Противовес, кг' : mode === 'body' ? 'Доп. вес, кг' : 'Вес, кг'}</th><th scope="col">Повторы</th></>}
        <th scope="col">{isTimed ? 'Тип' : 'Тип · запас'}</th>
        <th scope="col"><span className="sr">Выполнен</span></th>
      </tr></thead>
      <tbody>{item.sets.map((set, n) => {
        const base = editable && !set.done && blank(set) ? prefill(item, n, previous) : set
        const kind = set.kind || 'work'
        const info = [KIND_SHORT[kind], set.rir != null ? `запас ${rirText(set.rir)}` : ''].filter(Boolean).join(' · ')
        const weight = set.weight ?? base.weight, reps = set.reps ?? base.reps, seconds = set.seconds ?? base.seconds
        return <tr key={n} className={current === n ? 'cur' : ''} aria-current={current === n ? 'step' : undefined}>
          <td className="n">{n + 1}</td>
          {isTimed ? <>
            {cell(n, 'seconds', seconds ? fmtClock(seconds) : '—', set.seconds == null, 'время')}
            {mode === 'cardio' ? cell(n, 'distance', set.distance ? `${fmt(set.distance)} км` : '—', set.distance == null, 'дистанция') : <td/>}
          </> : <>
            {cell(n, 'weight', weight ? fmt(weight) : mode === 'body' ? 'свой' : weight === 0 ? '0' : '—', set.weight == null, 'вес')}
            {cell(n, 'reps', reps != null ? fmt(reps) : '—', set.reps == null, 'повторы')}
          </>}
          <td className="wv-info">{editable
            ? <button onClick={() => onOpen({t: 'set', i: index, s: n})} aria-label={`Подход ${n + 1}: тип и запас повторов${info ? ' — ' + info : ''}`}>{info || <Icon name="more" size={18} className="dim"/>}</button>
            : info}</td>
          <td className="ok">{editable
            ? <button className="wv-tick" aria-pressed={set.done} onClick={() => tick(n)} aria-label={`Подход ${n + 1}: ${set.done ? 'выполнен, снять отметку' : 'отметить выполненным'}`}>
              <span className={'tick' + (set.done ? ' on' : '')}><Icon name="check" size={18} strokeWidth={3}/></span></button>
            : set.done && <span className="tick on" role="img" aria-label="Выполнен"><Icon name="check" size={18} strokeWidth={3}/></span>}</td>
        </tr>
      })}</tbody>
    </table>}
    {editable && <button className="btn quiet sm" style={{alignSelf: 'flex-start'}} onClick={() => addSet(store, workoutId, index)}><Icon name="plus" size={18}/>Подход</button>}
  </section>
})

// ── Листы ──────────────────────────────────────────────────────────────────────────────
function SetSheet({set, number, isTimed, onPatch, onRemove, onClose}: {
  set: SetEntry; number: number; isTimed: boolean; onPatch: (change: (set: SetEntry) => void) => void; onRemove: () => void; onClose: () => void
}) {
  const kind: SetKind = set.kind || 'work'
  return <Sheet title={`Подход ${number}`} onClose={onClose} footer={<button className="btn primary wide" onClick={onClose}>Готово</button>}>
    <div className="label" style={{marginBottom: 6}}>Тип подхода</div>
    <Seg label="Тип подхода" value={kind} options={KIND_OPTIONS} onChange={next => onPatch(draft => { if (next === 'work') delete draft.kind; else draft.kind = next })}/>
    <p className="caption mt2">{KIND_NOTE[kind]}</p>
    {!isTimed && kind !== 'warmup' && <>
      <div className="rir mt4" role="group" aria-label="Запас повторов">
        <span className="label">Запас повторов</span>
        {[0, 1, 2, 3, 4].map(n => <button key={n} style={{background: set.rir === n ? undefined : 'var(--well)'}} aria-pressed={set.rir === n} aria-label={n === 4 ? '4 и больше' : String(n)}
          onClick={() => onPatch(draft => { if (draft.rir === n) delete draft.rir; else draft.rir = n })}>{rirText(n)}</button>)}
      </div>
      <p className="caption mt2">Сколько повторов ещё мог сделать. Помогает подсказке веса не торопить прибавку.</p>
    </>}
    <button className="btn danger wide mt6" onClick={() => { onRemove(); onClose() }}><Icon name="trash" size={20}/>Удалить подход</button>
  </Sheet>
}

function DateSheet({value, marked, onPick, onClose}: {value: string; marked: Set<string>; onPick: (date: string) => void; onClose: () => void}) {
  const now = today()
  const [month, setMonth] = useState(value.slice(0, 7))
  const grid = useMemo(() => monthGrid(month), [month])
  return <Sheet title="Дата тренировки" onClose={onClose}>
    <div className="wv-month-head">
      <button className="icon-btn" onClick={() => setMonth(shiftMonth(month, -1))} aria-label="Предыдущий месяц"><Icon name="back"/></button>
      <b aria-live="polite">{monthTitle.format(new Date(month + '-01T00:00:00Z'))}</b>
      <button className="icon-btn" disabled={month >= now.slice(0, 7)} style={month >= now.slice(0, 7) ? {opacity: 0.3} : undefined} onClick={() => setMonth(shiftMonth(month, 1))} aria-label="Следующий месяц"><Icon name="next"/></button>
    </div>
    <div className="month">
      {['пн', 'вт', 'ср', 'чт', 'пт', 'сб', 'вс'].map(day => <span key={day} className="wd">{day}</span>)}
      {grid.map((date, i) => date
        ? <button key={date} disabled={date > now} aria-pressed={date === value} aria-label={fmtDate(date) + (marked.has(date) ? ', есть тренировка' : '')}
          className={(date === now ? 'today' : '') + (marked.has(date) ? ' done' : '')} onClick={() => { onPick(date); onClose() }}>{Number(date.slice(8))}<i/></button>
        : <span key={'e' + i}/>)}
    </div>
    <p className="caption mt4">Можно записать тренировку задним числом. Будущие даты недоступны. Точкой отмечены дни с тренировками.</p>
  </Sheet>
}

function NameSheet({value, onSave, onClose}: {value: string; onSave: (name: string) => void; onClose: () => void}) {
  const [text, setText] = useState(value)
  const name = text.trim().slice(0, 80)
  return <Sheet title="Название тренировки" onClose={onClose} footer={
    <button className="btn primary wide" disabled={!name} onClick={() => { onSave(name); onClose() }}>Сохранить название</button>}>
    <label className="field"><span>Название</span>
      <input className="input" autoFocus value={text} maxLength={80} onChange={event => setText(event.target.value)}
        onKeyDown={event => { if (event.key === 'Enter' && name) { onSave(name); onClose() } }}/></label>
  </Sheet>
}

/** Сдержанный салют цветами дисков — только при рекордах и только если движение не отключено. */
function Confetti() {
  const [on, setOn] = useState(() => !window.matchMedia('(prefers-reduced-motion: reduce)').matches)
  const pieces = useMemo(() => Array.from({length: 24}, (_, i) => ({
    left: Math.random() * 100, delay: Math.random() * 0.5, size: 8 + Math.round(Math.random() * 8), color: PLATES[i % PLATES.length]})), [])
  useEffect(() => { const timer = setTimeout(() => setOn(false), 2600); return () => clearTimeout(timer) }, [])
  if (!on) return null
  return <div className="confetti" aria-hidden="true">
    {pieces.map((p, i) => <i key={i} style={{left: p.left + '%', width: p.size, height: p.size, background: p.color, animationDelay: p.delay + 's'}}/>)}
  </div>
}

function Records({records}: {records: PersonalRecord[]}) {
  return <ul className="list">
    {records.map((r, i) => <li key={i}><button className="item" onClick={() => go('/exercise/' + encodeURIComponent(r.exerciseId))}>
      <span className="item-icon" style={{background: 'var(--gold-soft)', color: 'var(--gold)'}}><Icon name="trophy" size={22}/></span>
      <span className="grow"><span className="item-title wrap" style={{display: 'block'}}>{r.name}</span><span className="item-sub">{RECORD_LABEL[r.kind]}</span></span>
      <span className="num gold" style={{fontSize: 22, fontWeight: 700, whiteSpace: 'nowrap'}}>{fmt(r.weight)} × {fmt(r.reps)}</span>
    </button></li>)}
  </ul>
}

// ── Итог сразу после завершения ────────────────────────────────────────────────────────
function Summary({workout}: {workout: Finished}) {
  const workouts = useWorkouts()
  const records = useMemo(() => recordsIn(workouts, workout), [workouts, workout])
  const last = useMemo(() => previousSame(workouts, workout), [workouts, workout])
  const [busy, setBusy] = useState(false)
  const total = volume(workout), sets = setsDone(workout), spent = minutes(workout)
  const exercises = workout.items.filter(item => item.sets.some(set => set.done))
  const delta = deltaText(total, last && volume(last))
  const [hero, unit] = total > 0 ? fmtVolume(total) : [fmt(sets), plural(sets, 'подход', 'подхода', 'подходов')]

  const save = async () => {
    setBusy(true)
    try {
      const recordIds = new Set(records.map(r => r.exerciseId))
      const blob = await renderShareCard({
        name: workout.name, date: fmtDate(workout.date), volume: total, sets, minutes: spent, delta, records: records.length,
        exercises: exercises.map(item => ({name: item.name, record: recordIds.has(item.exerciseId),
          result: setLabel(item, bestSet(item) || item.sets.filter(set => set.done).sort((a, b) => (b.seconds || 0) - (a.seconds || 0) || (b.reps || 0) - (a.reps || 0))[0])})),
      })
      const how = await shareOrDownload(blob, `gym-${workout.date}.png`, workout.name)
      if (how === 'saved') toast('Картинка сохранена в загрузки')
    } catch { toast('Не получилось собрать картинку. Попробуй ещё раз.') }
    setBusy(false)
  }

  return <div className="page">
    {records.length > 0 && <Confetti/>}
    <div className="cols">
      <div>
        <p className="caption">{fmtDateFull(workout.date)} · {workout.name}</p>
        <h1 className="h1 mt2">{records.length ? 'Тренировка с рекордом' : 'Тренировка записана'}</h1>
        <div className="summary-hero wv-hero mt6" aria-label={`${hero} ${unit}`}>{hero}<small>{unit}</small></div>
        <p className="muted mt2">{total > 0 ? 'Тоннаж' : 'Сделано'}{delta ? ` · ${delta}` : last ? '' : ' · первая такая тренировка'}</p>
        <div className="stats mt6">
          <Stat value={spent ? fmtDuration(spent).replace(' мин', '') : '—'} unit={spent ? 'мин' : undefined} label="Время"/>
          <Stat value={fmt(sets)} label="Подходы" delta={last ? <Delta now={sets} before={setsDone(last)}/> : undefined}/>
          <Stat value={fmt(exercises.length)} label="Упражнений"/>
        </div>
        {last && <p className="caption mt4">Сравнение — с тренировкой {fmtDate(last.date)}.</p>}
        <div className="col gap2 mt8">
          <button className="btn primary lg wide" onClick={() => go('/', {replace: true})}>Готово</button>
          <button className="btn lg wide" disabled={busy} onClick={() => void save()}><Icon name="share" size={22}/>{busy ? 'Собираю картинку…' : 'Сохранить итог картинкой'}</button>
          <button className="btn quiet wide" onClick={() => go('/workout/' + workout.id, {replace: true})}>Посмотреть подходы</button>
        </div>
      </div>
      <div>
        <section className="section">
          <div className="section-head"><h2 className="h2">{records.length ? 'Рекорды' : 'Что сделано'}</h2></div>
          {records.length > 0 && <Records records={records}/>}
          {exercises.length ? <ul className={'plain-list' + (records.length ? ' mt4' : '')}>
            {exercises.map(item => <li key={item.id} className="row-b">
              <span className="wrap">{item.name}</span>
              <span className="num muted" style={{fontSize: 18, flex: 'none'}}>{count(item.sets.filter(set => set.done).length, 'подход', 'подхода', 'подходов')}</span></li>)}
          </ul> : <p className="muted">В этой тренировке нет записанных подходов.</p>}
        </section>
      </div>
    </div>
  </div>
}

// ── Журнал: идущая или завершённая тренировка ──────────────────────────────────────────
function Journal({workout}: {workout: Finished}) {
  const {store, user} = useApp()
  const workouts = useWorkouts()
  const training = usePref('training')
  const gyms = usePref('gyms')
  const [editing, setEditing] = useState(false)
  const [open, setOpen] = useState<Open>(null)
  const close = useCallback(() => setOpen(null), [])
  const id = workout.id, items = workout.items
  const active = !workout.finished, trashed = !!workout.trashedAt
  const editable = !trashed && (active || editing)
  const date = today()

  const labels = useMemo(() => supersetLabels(items), [items])
  const previous = useMemo(() => new Map(items.map(item => [item.exerciseId, previousItem(workouts, item.exerciseId, id)])), [workouts, items, id])
  const records = useMemo(() => (workout.finished ? recordsIn(workouts, workout) : []), [workouts, workout])
  const last = useMemo(() => (workout.finished ? previousSame(workouts, workout) : undefined), [workouts, workout])
  const other = useMemo(() => workouts.find(w => !w.finished && !w.trashedAt && w.id !== id), [workouts, id])
  const marked = useMemo(() => new Set(open?.t === 'date' ? finishedOnly(workouts).map(w => w.date) : []), [workouts, open?.t])
  const next = active ? nextStep(items) : undefined
  const done = setsDone(workout), total = setsTotal(workout)
  const [vol, volUnit] = fmtVolume(volume(workout))
  const spent = minutes(workout)
  const canFill = editable && items.some(item => previous.get(item.exerciseId) && item.sets.some(set => !set.done && blank(set)))

  const change = (fn: (draft: Workout) => void) => editWorkout(store, id, fn)
  const snapshot = (): Workout => { const {id: _id, ...data} = structuredClone(workout); return data }
  const restore = (data: Workout) => void store.put('workout', id, data)

  const removeItem = (i: number) => {
    const before = snapshot()
    change(draft => { unlink(draft.items, i); draft.items.splice(i, 1) })
    toast(`«${items[i].name}» убрано`, 'Вернуть', () => restore(before))
  }
  const removeSet = (i: number, s: number) => {
    const before = snapshot()
    change(draft => { draft.items[i]?.sets.splice(s, 1) })
    toast('Подход удалён', 'Вернуть', () => restore(before))
  }
  const fill = () => {
    const before = snapshot()
    let filled = 0
    change(draft => {
      for (const item of draft.items) {
        const past = previous.get(item.exerciseId)
        if (!past) continue
        item.sets.forEach((set, n) => {
          if (set.done || !blank(set)) return
          const values = prefill(item, n, past)
          let touched = false
          for (const key of ['weight', 'reps', 'seconds', 'distance'] as const)
            if (values[key] != null) { set[key] = values[key]; touched = true }
          if (touched) filled++
        })
      }
    })
    if (filled) toast(`Заполнено: ${count(filled, 'подход', 'подхода', 'подходов')}. Отметь галочкой то, что сделал.`, 'Вернуть', () => restore(before))
    else toast('Пустых подходов с прошлыми результатами не нашлось')
  }
  const finish = () => {
    stopRest(user.id)
    try { localStorage.removeItem('gym4:cursor:' + user.id) } catch { /* не критично */ }
    finishWorkout(store, id)
    go(`/workout/${id}?done=1`, {replace: true})
  }
  const askFinish = () => {
    if (!done) toast('Пока нет ни одного записанного подхода. Отметь сделанное или отмени тренировку.')
    else if (done < total) setOpen({t: 'finish'})
    else finish()
  }
  const busy = () => { if (other) toast(`Сначала заверши или отмени идущую тренировку «${other.name}»`); return !!other }
  const reopen = () => {
    if (busy()) return
    change(draft => { resume(draft, Date.now()) })
    setEditing(false)
    toast('Тренировка снова идёт', 'Отменить', () => restore(snapshot()))
  }
  const repeat = () => {
    if (busy()) return
    const week = phase(training, date)
    const copy: Workout = {
      date, name: workout.name, finished: false, startedAt: Date.now(),
      ...(workout.planId ? {planId: workout.planId} : {}), ...(workout.dayId ? {dayId: workout.dayId} : {}),
      ...(workout.source ? {source: workout.source} : {}), ...(week ? {phase: week} : {}),
      gym: currentGym(gyms).name, items: repeatItems(items),
    }
    void store.put('workout', uid(), copy)
    go('/live')
  }
  const trash = () => {
    trashWorkout(store, id)
    toast('Тренировка в корзине', 'Вернуть', () => restoreWorkout(store, id))
    back('/history')
  }

  const at = open && 'i' in open ? items[open.i] : undefined
  const atSet = open && 's' in open ? at?.sets[open.s] : undefined
  const pad = open?.t === 'num' && at && atSet ? (() => {
    const {i, s, field} = open
    const base = atSet.done || !blank(atSet) ? atSet : prefill(at, s, previous.get(at.exerciseId))
    const title = field === 'weight' ? (assisted(at.name) ? 'Противовес' : modeOf(at) === 'body' ? 'Доп. вес' : 'Вес')
      : field === 'reps' ? 'Повторения' : field === 'seconds' ? 'Время, секунды' : 'Дистанция'
    return <Numpad title={`${title} · подход ${s + 1}`} unit={field === 'weight' ? 'кг' : field === 'seconds' ? 'с' : field === 'distance' ? 'км' : undefined}
      value={atSet[field] ?? base[field]} decimal={field === 'weight' || field === 'distance'} onClose={close}
      onDone={value => change(draft => { const set = draft.items[i]?.sets[s]; if (!set) return; if (value == null) delete set[field]; else set[field] = value })}/>
  })() : null

  return <div className={'page' + (active ? ' wv-active' : '')}>
    <button className="back" onClick={() => (active ? go('/live') : back('/history'))}><Icon name="back" size={20}/>{active ? 'К подходу' : 'История'}</button>
    <header className="page-head">
      <div className="grow">
        <div className="eyebrow">{fmtDateFull(workout.date)}{workout.date === date ? ', сегодня' : ''}</div>
        <h1 className="h1 wrap">{workout.name}</h1>
      </div>
      <div className="page-tools">
        {editable && <button className="icon-btn" onClick={() => setOpen({t: 'name'})} aria-label="Переименовать тренировку"><Icon name="edit"/></button>}
        {editable && <button className="icon-btn" onClick={() => setOpen({t: 'date'})} aria-label="Изменить дату тренировки"><Icon name="calendar"/></button>}
        {!active && !trashed && <button className={'btn sm' + (editing ? ' ink' : '')} aria-pressed={editing} onClick={() => setEditing(!editing)}>{editing ? 'Готово' : 'Изменить'}</button>}
      </div>
    </header>
    {(active || trashed || workout.phase || workout.gym) && <div className="chips wrap" style={{marginTop: 'calc(-1 * var(--s2))'}}>
      {active && <span className="tag action">идёт тренировка</span>}
      {trashed && <span className="tag bad">в корзине</span>}
      {workout.phase && <span className="tag">{workout.phase}</span>}
      {workout.gym && <span className="tag">{workout.gym}</span>}
    </div>}
    {trashed && <p className="banner mt4"><Icon name="trash" size={20}/>Тренировка в корзине и не учитывается в статистике. Её можно восстановить или удалить навсегда.</p>}

    <div className="wv-layout mt6">
      <aside className="wv-side">
        <section className="section" aria-label="Итоги тренировки" style={{marginTop: 0}}>
          {active ? <div className="stats">
            <Stat value={<>{done}<small>из {total}</small></>} label="Подходы"/>
            <Stat value={vol} unit={volUnit} label="Тоннаж"/>
            <Stat value={fmt(items.length)} label="Упражнений"/>
          </div> : <div className="stats four">
            <Stat value={vol} unit={volUnit} label="Тоннаж"/>
            <Stat value={fmt(done)} label="Подходы"/>
            <Stat value={spent ? fmtDuration(spent).replace(' мин', '') : '—'} unit={spent ? 'мин' : undefined} label="Время"/>
            <Stat value={fmt(items.length)} label="Упражнений"/>
          </div>}
        </section>

        {records.length > 0 && <section className="section">
          <div className="section-head"><h2 className="h2">Рекорды</h2></div>
          <Records records={records}/>
        </section>}

        {last && <section className="section">
          <div className="section-head"><h2 className="h2">К прошлому разу</h2><button onClick={() => go('/workout/' + last.id)}>{fmtDate(last.date)}</button></div>
          <ul className="plain-list wv-cmp">
            {([['Тоннаж', Math.round(volume(workout)), Math.round(volume(last)), ' кг'], ['Подходы', done, setsDone(last), ''], ['Время', spent, minutes(last), ' мин']] as const)
              .map(([name, now, before, suffix]) => <li key={name} className="row-b">
                <span>{name}</span>
                <span className="row gap2"><b className="num">{fmt(now)}{suffix}</b><Delta now={now} before={before} unit={suffix}/></span></li>)}
          </ul>
        </section>}

        {(workout.note || editable) && <section className="section">
          <div className="section-head"><h2 className="h2">Заметка</h2>{editable && <button onClick={() => setOpen({t: 'wnote'})}>{workout.note ? 'Изменить' : 'Добавить'}</button>}</div>
          {workout.note ? <p className="well wrap wv-note">{workout.note}</p> : <p className="caption">Как прошла тренировка, самочувствие, что поменять в следующий раз.</p>}
        </section>}
      </aside>

      <div className="wv-main">
        <section className="section">
          <div className="section-head"><h2 className="h2">Упражнения</h2>{canFill && <button onClick={fill}>Заполнить по прошлой тренировке</button>}</div>
          {items.length ? <div className="wv-grid">
            {items.map((item, i) => <ExerciseCard key={item.id} workoutId={id} item={item} index={i} editable={editable} hints={active} label={labels[i]}
              previous={previous.get(item.exerciseId)} current={next && next[0] === i ? next[1] : undefined} onOpen={setOpen}/>)}
          </div> : <Empty icon="barbell" title="Упражнений нет" text={editable ? 'Добавь первое упражнение — подходы появятся в таблице.' : 'В этой тренировке не осталось записанных упражнений.'}/>}
          {editable && <button className="btn wide mt4" onClick={() => setOpen({t: 'add'})}><Icon name="plus" size={20}/>Добавить упражнения</button>}
        </section>
      </div>

      <div className="wv-acts">
        <section className="section" aria-label="Действия с тренировкой">
          {active ? <button className="btn quiet wide" onClick={() => setOpen({t: 'cancel'})}>Отменить тренировку</button>
            : trashed ? <div className="col gap2">
              <button className="btn primary wide" onClick={() => { restoreWorkout(store, id); toast('Тренировка восстановлена') }}><Icon name="undo" size={20}/>Восстановить</button>
              <button className="btn danger wide" onClick={() => setOpen({t: 'purge'})}><Icon name="trash" size={20}/>Удалить навсегда</button>
            </div> : <div className="col gap2">
              <button className="btn primary wide" disabled={!items.length} onClick={repeat}><Icon name="refresh" size={20}/>Повторить тренировку</button>
              <button className="btn wide" onClick={reopen}><Icon name="play" size={20}/>Возобновить</button>
              <button className="btn danger wide" onClick={trash}><Icon name="trash" size={20}/>В корзину</button>
              <p className="caption">«Повторить» начнёт сегодня новую тренировку с теми же упражнениями. «Возобновить» снова откроет эту, чтобы дописать подходы.</p>
            </div>}
        </section>
      </div>
    </div>

    {active && <div className="wv-bar">
      <button className="btn" onClick={() => go('/live')} aria-label="Вернуться к подходу"><Icon name="back" size={20}/><span className="wv-long">Вернуться к подходу</span><span className="wv-short">К подходу</span></button>
      <button className="btn good" onClick={askFinish}>Завершить тренировку</button>
    </div>}

    {pad}
    {open?.t === 'set' && at && atSet && <SetSheet set={atSet} number={open.s + 1} isTimed={timed(at)} onClose={close}
      onPatch={fn => change(draft => { const set = draft.items[open.i]?.sets[open.s]; if (set) fn(set) })} onRemove={() => removeSet(open.i, open.s)}/>}

    {open?.t === 'menu' && at && <Sheet title={at.name} onClose={close}>
      <div className="list">
        <Row icon="history" title="История упражнения" sub="Прошлые подходы, график и рекорды" onClick={() => setOpen({t: 'history', i: open.i})}/>
        <Row icon="info" title="Техника" sub="Фото фаз и видео" onClick={() => setOpen({t: 'technique', i: open.i})}/>
        {editable && <>
          <Row icon="note" title="Заметка к упражнению" sub={at.note || 'Например: локти ближе, пауза внизу'} onClick={() => setOpen({t: 'note', i: open.i})}/>
          <Row icon="swap" title="Заменить упражнение" sub="Выполненные подходы останутся под прежним названием" onClick={() => setOpen({t: 'replace', i: open.i})}/>
          {active && <Row icon="timer" title="Отдых после подхода" sub={`${at.rest ?? training.rest ?? 90} с${at.rest == null ? ' · общий' : ''}`} onClick={() => setOpen({t: 'rest', i: open.i})}/>}
          {labels[open.i]
            ? <Row icon="link" title="Убрать из суперсета" sub={`Суперсет ${labels[open.i]!.group}, упражнение ${labels[open.i]!.letter}`} chevron={false}
              onClick={() => { change(draft => { unlink(draft.items, open.i) }); close(); toast('Упражнение убрано из суперсета') }}/>
            : null}
          {open.i < items.length - 1 && !(labels[open.i] && items[open.i + 1].superset === at.superset) &&
            <Row icon="link" title="Суперсет со следующим" sub={`В паре с «${items[open.i + 1].name}»: подходы по очереди, отдых после раунда`} chevron={false}
              onClick={() => { change(draft => { linkNext(draft.items, open.i) }); close(); toast('Упражнения объединены в суперсет') }}/>}
          {open.i > 0 && <Row icon="up" title="Переместить выше" chevron={false} onClick={() => { change(draft => { moveItem(draft.items, open.i, -1) }); setOpen({t: 'menu', i: open.i - 1}) }}/>}
          {open.i < items.length - 1 && <Row icon="down" title="Переместить ниже" chevron={false} onClick={() => { change(draft => { moveItem(draft.items, open.i, 1) }); setOpen({t: 'menu', i: open.i + 1}) }}/>}
          <Row icon="trash" title="Убрать из тренировки" sub="Можно вернуть сразу после удаления" chevron={false} onClick={() => { close(); removeItem(open.i) }}/>
        </>}
      </div>
    </Sheet>}
    {open?.t === 'history' && at && <HistorySheet item={at} excludeId={id} onClose={close}/>}
    {open?.t === 'technique' && at && <TechniqueSheet name={at.name} onClose={close}/>}
    {open?.t === 'note' && at && <TextSheet title="Заметка к упражнению" value={at.note || ''} placeholder="Что помнить в следующий раз" onClose={close}
      onSave={text => change(draft => { const item = draft.items[open.i]; if (!item) return; if (text) item.note = text; else delete item.note })}/>}
    {open?.t === 'replace' && at && <Picker title="Чем заменить" multiple={false} onClose={close}
      onPick={([name]) => { swapExercise(store, id, open.i, name); toast('Упражнение заменено. Выполненные подходы сохранены.') }}/>}
    {open?.t === 'rest' && at && <Sheet title="Отдых после подхода" onClose={close}>
      <div className="chips wrap">{[30, 45, 60, 90, 120, 150, 180, 240, 300].map(seconds => <button key={seconds} className="chip" style={{minHeight: 48, padding: '0 18px', fontSize: 16}}
        aria-pressed={at.rest === seconds} onClick={() => { change(draft => { if (draft.items[open.i]) draft.items[open.i].rest = seconds }); close() }}>{seconds < 60 ? seconds + ' с' : fmtClock(seconds)}</button>)}</div>
      <button className="btn wide mt4" onClick={() => { change(draft => { delete draft.items[open.i]?.rest }); close() }}>Как в настройках ({training.rest ?? 90} с)</button>
      <p className="caption mt4">Действует на это упражнение в этой тренировке. Таймер запускается в режиме подхода, а не из этой таблицы.</p>
    </Sheet>}
    {open?.t === 'add' && <Picker onClose={close} onPick={names => addExercise(store, id, names)}/>}
    {open?.t === 'date' && <DateSheet value={workout.date} marked={marked} onClose={close}
      onPick={picked => { if (picked !== workout.date && picked <= date) { change(draft => { draft.originalDate ||= draft.date; draft.date = picked }); toast(`Дата изменена: ${fmtDate(picked)}`) } }}/>}
    {open?.t === 'name' && <NameSheet value={workout.name} onClose={close} onSave={name => change(draft => { draft.name = name })}/>}
    {open?.t === 'wnote' && <TextSheet title="Заметка к тренировке" value={workout.note || ''} placeholder="Как прошло, самочувствие, что поменять" onClose={close}
      onSave={text => change(draft => { if (text) draft.note = text; else delete draft.note })}/>}
    {open?.t === 'finish' && <Confirm title="Завершить тренировку?" action="Завершить" onClose={close} onConfirm={finish}
      text={`Сделано ${done} из ${total} подходов. Неотмеченные подходы в историю не попадут.`}/>}
    {open?.t === 'cancel' && <Confirm title="Отменить тренировку?" action="Отменить тренировку" danger onClose={close}
      text={done ? `Записанные подходы (${done}) будут удалены. Чтобы сохранить сделанное, заверши тренировку.` : 'Тренировка будет удалена.'}
      onConfirm={() => { stopRest(user.id); go('/', {replace: true}); void deleteWorkout(store, id) }}/>}
    {open?.t === 'purge' && <Confirm title="Удалить навсегда?" action="Удалить навсегда" danger onClose={close}
      text="Тренировка исчезнет со всех устройств, вернуть её будет нельзя."
      onConfirm={() => { go('/history', {replace: true}); void deleteWorkout(store, id) }}/>}
  </div>
}

export default function WorkoutView({id}: {id?: string}) {
  const route = useRoute()
  const data = useRecord('workout', id)
  const workout = useMemo<Finished | undefined>(() => (data && id ? {...data, id} : undefined), [data, id])
  if (!workout) return <div className="page">
    <button className="back" onClick={() => back('/history')}><Icon name="back" size={20}/>История</button>
    <Empty icon="history" title="Тренировка не найдена" text="Возможно, она удалена или ещё не загрузилась с другого устройства.">
      <button className="btn primary" onClick={() => go('/history')}>Открыть историю</button>
    </Empty>
  </div>
  if (route.query.get('done') === '1' && workout.finished && !workout.trashedAt) return <Summary workout={workout}/>
  return <Journal workout={workout}/>
}
