// Режим тренировки. Один экран — один подход: всё нужное в зоне большого пальца,
// запись подхода — одно касание, отдых запускается сам.
import {useCallback, useEffect, useMemo, useRef, useState} from 'react'
import {addExercise, addSet, deleteWorkout, editWorkout, finishWorkout, logSet, prefill, previousItem, swapExercise, unlogSet} from '../data/actions'
import {setPref, useApp, usePref, useWorkouts} from '../data/hooks'
import {adjustRest, startRest, stopRest, useRest} from '../data/rest'
import {allExercises, exerciseImage, lookup} from '../domain/exerciseDatabase'
import {modeOf, timed} from '../domain/exerciseMode'
import {assisted, bests, exerciseHistory, setsDone, setsTotal} from '../domain/metrics'
import {advice, alternatives, currentGym, nextStep, plateLoad, stepFor} from '../domain/planning'
import type {SetEntry, SetKind, Workout, WorkoutItem} from '../domain/types'
import {Icon} from '../ui/icons'
import {Barbell, Confirm, fmt, fmtClock, fmtDate, haptic, NumberField, Numpad, Row, Seg, Sheet, toast} from '../ui/kit'
import {go} from '../ui/router'
import Picker from './Picker'

type Cursor = [number, number]
const KIND_LABEL: Record<SetKind, string> = {work: 'Рабочий', warmup: 'Разминка', drop: 'Дроп-сет', failure: 'До отказа'}
const KIND_SHORT: Record<SetKind, string> = {work: '', warmup: 'разм.', drop: 'дроп', failure: 'отказ'}

/** Не даёт экрану погаснуть во время тренировки (где браузер это поддерживает). */
function useWakeLock(enabled: boolean) {
  useEffect(() => {
    if (!enabled || !('wakeLock' in navigator)) return
    let lock: WakeLockSentinel | undefined, alive = true
    const acquire = () => { if (document.visibilityState === 'visible') void navigator.wakeLock.request('screen').then(l => { if (alive) lock = l; else void l.release() }).catch(() => {}) }
    acquire()
    document.addEventListener('visibilitychange', acquire)
    return () => { alive = false; document.removeEventListener('visibilitychange', acquire); void lock?.release().catch(() => {}) }
  }, [enabled])
}

function useElapsed(startedAt: number | undefined) {
  const [, tick] = useState(0)
  useEffect(() => { const timer = setInterval(() => tick(n => n + 1), 1000); return () => clearInterval(timer) }, [])
  return startedAt ? Math.floor((Date.now() - startedAt) / 1000) : 0
}

function Dial({label, value, unit, step, decimal, quick, onChange}: {
  label: string; value?: number; unit?: string; step: number; decimal?: boolean; quick?: number[]; onChange: (value: number | undefined) => void
}) {
  const [pad, setPad] = useState(false)
  const bump = (delta: number) => { haptic(8); onChange(Math.max(0, Math.round(((value || 0) + delta) * 100) / 100)) }
  return <div className="dial">
    <span className="dial-label">{label}</span>
    <button className={'dial-value' + (value == null ? ' blank' : '')} onClick={() => setPad(true)}>
      <span className="sr-only">{label}: </span>{value == null
        ? <><span aria-hidden="true">0{unit && <small> {unit}</small>}</span><span className="sr-only">не указано</span></>
        : <>{fmt(value)}{unit && <small> {unit}</small>}</>}<span className="sr-only">. Изменить</span>
    </button>
    <div className="dial-steps">
      <button onClick={() => bump(-step)} aria-label={`${label}: минус ${fmt(step)}`}>−{fmt(step)}</button>
      <button onClick={() => bump(step)} aria-label={`${label}: плюс ${fmt(step)}`}>+{fmt(step)}</button>
    </div>
    {pad && <Numpad title={label} unit={unit} value={value} decimal={decimal} quick={quick} onDone={onChange} onClose={() => setPad(false)}/>}
  </div>
}

type Watch = {from?: number; base: number}
const readWatch = (storageKey: string) => { try { return JSON.parse(localStorage.getItem(storageKey) || 'null') as Watch | null } catch { return null } }
/** Сколько секунд сейчас на секундомере подхода (идущем или на паузе); null — секундомер не трогали. */
const watchSeconds = (storageKey: string) => {
  const state = readWatch(storageKey)
  return state ? state.base + (state.from ? Math.floor((Date.now() - state.from) / 1000) : 0) : null
}

/** Секундомер для упражнений на время. Момент старта хранится, поэтому блокировка экрана его не сбивает. */
function Stopwatch({storageKey, value, target, onChange}: {storageKey: string; value?: number; target?: number; onChange: (seconds: number) => void}) {
  const read = () => readWatch(storageKey)
  const [state, setState] = useState(read)
  const [, tick] = useState(0)
  const [pad, setPad] = useState(false)
  useEffect(() => { setState(read()) }, [storageKey])   // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!state?.from) return
    const timer = setInterval(() => tick(n => n + 1), 250)
    return () => clearInterval(timer)
  }, [state?.from])
  const save = (next: {from?: number; base: number} | null) => {
    try { if (next) localStorage.setItem(storageKey, JSON.stringify(next)); else localStorage.removeItem(storageKey) } catch { /* без сохранения */ }
    setState(next)
  }
  const running = !!state?.from
  const seconds = state ? state.base + (state.from ? Math.floor((Date.now() - state.from) / 1000) : 0) : value || 0
  const toggle = () => {
    haptic(10)
    if (running) { save({base: seconds}); onChange(seconds) }
    else save({from: Date.now(), base: state?.base ?? 0})
  }
  return <div className="dial" style={{gridColumn: '1 / -1'}}>
    <span className="dial-label">Время{target ? ` · цель ${fmtClock(target)}` : ''}</span>
    <button className="dial-value" onClick={() => setPad(true)} aria-label={`Время ${fmtClock(seconds)}. Ввести вручную`}>{fmtClock(seconds)}</button>
    <div className="dial-steps">
      <button onClick={toggle}><Icon name={running ? 'pause' : 'play'} size={22}/>&nbsp;{running ? 'Пауза' : seconds ? 'Дальше' : 'Старт'}</button>
      <button onClick={() => { save(null); onChange(0) }} disabled={!seconds}>Сброс</button>
    </div>
    {pad && <Numpad title="Время, секунды" unit="с" value={seconds || undefined} decimal={false} onDone={v => { save(v ? {base: v} : null); onChange(v || 0) }} onClose={() => setPad(false)}/>}
  </div>
}

function PlateSheet({weight, onClose}: {weight: number; onClose: () => void}) {
  const gym = currentGym(usePref('gyms'))
  const [total, setTotal] = useState<number | undefined>(weight || gym.bar)
  const load = plateLoad(total || 0, gym.bar, gym.plates)
  return <Sheet title="Блины на штангу" onClose={onClose}>
    <NumberField label="Общий вес" unit="кг" value={total} decimal onChange={setTotal}/>
    <div className="panel tight mt4"><Barbell plates={load.plates} rest={load.rest}/></div>
    <p className="lead mt4">{load.plates.length ? <>На каждую сторону: <b className="num" style={{fontSize: 22}}>{load.plates.map(p => fmt(p)).join(' + ')}</b> кг</> : (total || 0) <= gym.bar ? 'Пустой гриф.' : 'Не набирается доступными блинами.'}</p>
    {!load.possible && load.rest > 0 && <p className="banner mt2"><Icon name="warn" size={20}/>Точно не набрать: не хватает {fmt(load.rest)} кг. Ближайший вес — {fmt((total || 0) - load.rest)} кг.</p>}
    <p className="caption mt4">{gym.name}: гриф {fmt(gym.bar)} кг, блины {gym.plates.map(p => fmt(p)).join(', ')} кг. Изменить — в настройках зала.</p>
  </Sheet>
}

export function HistorySheet({item, excludeId, onClose}: {item: {exerciseId: string; name: string}; excludeId?: string; onClose: () => void}) {
  const workouts = useWorkouts()
  const history = useMemo(() => exerciseHistory(workouts.filter(w => w.id !== excludeId), item.exerciseId).slice(0, 6), [workouts, item.exerciseId, excludeId])
  return <Sheet title="История" onClose={onClose} footer={<button className="btn wide" onClick={() => { onClose(); go('/exercise/' + encodeURIComponent(item.exerciseId)) }}>График и рекорды</button>}>
    <p className="muted">{item.name}</p>
    {!history.length ? <p className="mt4">Это упражнение ещё не выполнялось — после первой тренировки здесь появятся прошлые подходы.</p>
      : <div className="plain-list mt2">{history.map(({workout, item: past}) => <div key={workout.id}>
        <div className="caption">{fmtDate(workout.date)}</div>
        <div className="chips wrap mt2">{past.sets.filter(s => s.done).map((s, i) =>
          <span key={i} className="tag" style={{fontSize: 16, padding: '4px 10px'}}><span className="num">{setLabel(past, s)}</span>{s.kind && s.kind !== 'work' ? ' ' + KIND_SHORT[s.kind] : ''}{s.rir != null ? ` · запас ${s.rir}` : ''}</span>)}</div>
      </div>)}</div>}
  </Sheet>
}

export function TechniqueSheet({name, onClose}: {name: string; onClose: () => void}) {
  const item = lookup(name)
  return <Sheet title="Техника" onClose={onClose}>
    <p className="h3">{item?.name || name}</p>
    {item?.english && <p className="caption">{item.english}</p>}
    {item?.images.length ? <div className="row gap2 mt4">{item.images.slice(0, 2).map((src, i) =>
      <img key={src} src={exerciseImage(src)} alt={i ? 'Конечное положение' : 'Исходное положение'} style={{width: '50%', borderRadius: 12, background: 'var(--well)', aspectRatio: '4/3', objectFit: 'cover'}} loading="lazy"/>)}</div>
      : <p className="muted mt4">Для этого упражнения нет иллюстраций.</p>}
    {item && <p className="mt4"><b>Основная группа:</b> {item.primary}{item.secondary.length ? <><br/><b>Также работают:</b> {item.secondary.join(', ')}</> : null}</p>}
    <a className="btn wide mt4" href={'https://www.youtube.com/results?search_query=' + encodeURIComponent((item?.english || name) + ' техника')} target="_blank" rel="noopener noreferrer"><Icon name="play" size={20}/>Найти видео</a>
  </Sheet>
}

export function setLabel(item: {name: string; mode?: WorkoutItem['mode']; reps?: string}, set: SetEntry) {
  if (timed({name: item.name, mode: item.mode, reps: item.reps || ''})) return fmtClock(set.seconds || 0) + (set.distance ? ` · ${fmt(set.distance)} км` : '')
  return `${set.weight ? fmt(set.weight) : modeOf({name: item.name, mode: item.mode, reps: ''}) === 'body' ? 'свой' : '0'} × ${fmt(set.reps ?? 0)}`
}

export default function Live() {
  const {store, user} = useApp()
  const workouts = useWorkouts()
  const training = usePref('training')
  const gyms = usePref('gyms')
  const gym = currentGym(gyms)
  const workout = useMemo(() => workouts.filter(w => !w.finished && !w.trashedAt).sort((a, b) => (b.startedAt || 0) - (a.startedAt || 0))[0], [workouts])
  const cursorKey = 'gym4:cursor:' + user.id
  const [cursor, setCursorState] = useState<Cursor | null>(() => {
    try { const saved = JSON.parse(localStorage.getItem(cursorKey) || 'null'); return saved && saved.id === workout?.id ? [saved.i, saved.s] : null } catch { return null }
  })
  const setCursor = useCallback((next: Cursor | null) => {
    setCursorState(next)
    try { if (next && workout) localStorage.setItem(cursorKey, JSON.stringify({id: workout.id, i: next[0], s: next[1]})) } catch { /* позиция не критична */ }
  }, [cursorKey, workout])
  const [sheet, setSheet] = useState<null | 'menu' | 'replace' | 'note' | 'machine' | 'plates' | 'history' | 'technique' | 'add' | 'catalog' | 'kind' | 'rest' | 'step' | 'finish' | 'cancel'>(null)
  const {rest, left, over, progress} = useRest(user.id, training.signal !== false)
  const elapsed = useElapsed(workout?.startedAt)
  const swipe = useRef<{x: number; y: number} | null>(null)
  useWakeLock(training.keepAwake !== false)

  useEffect(() => { if (!workout) go('/', {replace: true}) }, [workout])
  if (!workout) return null

  const items = workout.items
  const fallback = nextStep(items) || (items.length ? [items.length - 1, Math.max(0, items[items.length - 1].sets.length - 1)] as Cursor : null)
  const valid = cursor && items[cursor[0]]?.sets[cursor[1]] ? cursor : fallback
  const allDone = items.length > 0 && !nextStep(items)

  if (!valid) {
    return <div className="live-screen">
      <div className="live-top"><button className="icon-btn" onClick={() => go('/')} aria-label="Свернуть тренировку"><Icon name="down"/></button><div className="mid"><b>{workout.name}</b></div><span style={{width: 48}}/></div>
      <div className="live-body" style={{justifyContent: 'center'}}>
        <div className="empty"><Icon name="barbell" size={44}/><h2 className="h2">Пустая тренировка</h2><p>Добавь первое упражнение — дальше всё как обычно.</p>
          <button className="btn primary lg" onClick={() => setSheet('add')}><Icon name="plus"/>Добавить упражнение</button>
          <button className="btn quiet" onClick={() => { void deleteWorkout(store, workout.id); stopRest(user.id) }}>Отменить тренировку</button></div>
      </div>
      {sheet === 'add' && <Picker onClose={() => setSheet(null)} onPick={names => addExercise(store, workout.id, names)}/>}
    </div>
  }

  const [i, s] = valid
  const item = items[i], set = item.sets[s]
  const previous = previousItem(workouts, item.exerciseId, workout.id)
  const blank = {...item, sets: item.sets.map((x, n) => (n === s ? {done: false, kind: x.kind} : x))}
  const base = prefill(blank, s, previous)
  const isTimed = timed(item), mode = modeOf(item), isAssisted = assisted(item.name)
  const weight = set.weight ?? base.weight, reps = set.reps ?? base.reps
  const seconds = set.seconds ?? (set.done ? 0 : undefined)
  const step = stepFor(item, training, gym)
  const kind: SetKind = set.kind || 'work'
  const sameKindIndex = item.sets.slice(0, s).filter(x => (x.kind || 'work') === kind).length
  const lastSet = previous?.sets.filter(x => x.done && (x.kind || 'work') === kind)[sameKindIndex]
  const tip = previous && kind === 'work' ? advice(previous, training, gym, item) : null
  const prior = bests(workouts, item.exerciseId, {date: '9999-12-31', id: workout.id})
  const barbell = !isTimed && lookup(item.name)?.equipment === 'barbell'
  const load = barbell && weight ? plateLoad(weight, gym.bar, gym.plates) : null
  const done = setsDone(workout), total = setsTotal(workout)
  const resting = rest && rest.workout === workout.id
  const upcoming = nextStep(items, valid)

  const watchKey = `gym4:watch:${workout.id}:${item.id}:${s}`
  const patch = (values: Partial<SetEntry>) => editWorkout(store, workout.id, w => { Object.assign(w.items[i].sets[s], values) })
  const jump = (index: number) => {
    const target = items[index]
    if (!target) return
    const open = target.sets.findIndex(x => !x.done)
    setCursor([index, open < 0 ? target.sets.length - 1 : open])
  }

  const record = () => {
    // Записывается то, что показывает секундомер (в том числе идущий), а не цель из программы.
    const values: Partial<SetEntry> = isTimed ? {seconds: watchSeconds(watchKey) ?? set.seconds ?? 0, distance: set.distance}
      : {weight: weight ?? 0, reps: reps ?? 0, ...(set.rir != null ? {rir: set.rir} : {})}
    if (!isTimed && !(values.reps! > 0)) { toast('Укажи число повторений'); return }
    if (isTimed && !(values.seconds! > 0)) { toast('Запусти секундомер или введи время'); return }
    haptic([12, 40, 12])
    if (isTimed) { try { localStorage.removeItem(watchKey) } catch { /* не критично */ } }
    logSet(store, workout.id, i, s, values)
    const after = structuredClone(items); after[i].sets[s] = {...set, ...values, done: true}
    const next = nextStep(after, valid)
    // В суперсете между упражнениями пары отдыха нет — он идёт после раунда.
    const withinPair = next && item.superset && after[next[0]].superset === item.superset && next[0] !== i && next[1] === s
    const seconds = withinPair ? 0 : item.rest ?? training.rest ?? 90
    if (next && seconds) startRest(user.id, workout.id, seconds, `${after[next[0]].name} — подход ${next[1] + 1}`); else stopRest(user.id)
    const isRecord = !isTimed && !isAssisted && kind !== 'warmup' && prior.weight > 0 && values.weight! > prior.weight
    const was = valid
    setCursor(next || valid)
    toast(isRecord ? `Рекорд веса: ${fmt(values.weight)} кг` : 'Подход записан', 'Отменить', () => { unlogSet(store, workout.id, was[0], was[1]); stopRest(user.id); setCursor(was) })
  }

  const finish = () => {
    stopRest(user.id)
    try { localStorage.removeItem(cursorKey) } catch { /* не критично */ }
    finishWorkout(store, workout.id)
    go('/workout/' + workout.id + '?done=1', {replace: true})
  }
  const removeItem = () => {
    const snapshot = structuredClone(workout) as Workout
    editWorkout(store, workout.id, w => { w.items.splice(i, 1) })
    setCursor(null)
    toast(`«${item.name}» убрано`, 'Вернуть', () => void store.put('workout', workout.id, (({id: _id, ...data}) => data)(snapshot as Workout & {id: string})))
  }
  const defer = () => { editWorkout(store, workout.id, w => { w.items.push(...w.items.splice(i, 1)) }); setCursor(null); toast('Упражнение перенесено в конец') }

  const replace = (name: string) => { swapExercise(store, workout.id, i, name); setCursor(null); toast('Упражнение заменено. Выполненные подходы сохранены.') }
  const candidates = sheet === 'replace' ? alternatives(item, allExercises().map(x => x.name), gym, workouts) : []

  return <div className="live-screen"
    onTouchStart={e => { swipe.current = {x: e.touches[0].clientX, y: e.touches[0].clientY} }}
    onTouchEnd={e => {
      const from = swipe.current; swipe.current = null
      if (!from || sheet) return
      const dx = e.changedTouches[0].clientX - from.x, dy = e.changedTouches[0].clientY - from.y
      if (Math.abs(dx) > 70 && Math.abs(dx) > Math.abs(dy) * 2) jump(i + (dx < 0 ? 1 : -1))
    }}>
    <div className="live-top">
      <button className="icon-btn" onClick={() => go('/')} aria-label="Свернуть тренировку"><Icon name="down"/></button>
      <div className="mid"><div className="num" aria-label={`Прошло ${fmtClock(elapsed)}`}>{fmtClock(elapsed)}</div><div className="caption">{done} из {total} подходов</div></div>
      <button className="icon-btn" onClick={() => go('/workout/' + workout.id)} aria-label="Вся тренировка"><Icon name="list"/></button>
    </div>
    <div className="segments" aria-hidden="true">
      {items.map((x, n) => <i key={x.id} className={n === i ? 'cur' : ''} style={{'--p': x.sets.length ? x.sets.filter(y => y.done).length / x.sets.length : 0} as React.CSSProperties}/>)}
    </div>

    <div className="live-body">
      <div className="live-title">
        <div className="grow">
          <div className="caption">Упражнение {i + 1} из {items.length}{item.superset ? ' · суперсет' : ''}</div>
          <h1 className="wrap">{item.name}</h1>
        </div>
        <button className="icon-btn" disabled={i === 0} onClick={() => jump(i - 1)} aria-label="Предыдущее упражнение"><Icon name="back"/></button>
        <button className="icon-btn" disabled={i === items.length - 1} onClick={() => jump(i + 1)} aria-label="Следующее упражнение"><Icon name="next"/></button>
        <button className="icon-btn solid" onClick={() => setSheet('menu')} aria-label="Действия с упражнением"><Icon name="more"/></button>
      </div>

      <div className="setline" role="group" aria-label="Подходы">
        {item.sets.map((x, n) => {
          const pr = x.done && !isTimed && prior.weight > 0 && (x.weight || 0) > prior.weight && x.kind !== 'warmup'
          return <button key={n} className={'setchip' + (x.done ? ' done' : '') + (n === s ? ' cur' : '') + (x.kind === 'warmup' ? ' warm' : '') + (pr ? ' pr' : '')}
            aria-current={n === s ? 'step' : undefined} onClick={() => setCursor([i, n])}
            >
            <span className="sr-only">Подход {x.done ? `${n + 1}: ` : ''}</span>{x.done ? setLabel(item, x) : n + 1}{' '}
            {(x.kind && x.kind !== 'work') ? <small>{KIND_SHORT[x.kind]}</small> : x.done ? null : <small>{item.reps && !isTimed ? item.reps : ''}</small>}
          </button>
        })}
        <button className="setchip" style={{minWidth: 52}} onClick={() => { addSet(store, workout.id, i); setCursor([i, item.sets.length]) }} aria-label="Добавить подход"><Icon name="plus" size={20}/></button>
      </div>

      {item.note && <p className="well small mt4 wrap"><Icon name="note" size={16} style={{display: 'inline', verticalAlign: '-3px', marginRight: 6}}/>{item.note}</p>}
      {gym.machines[item.exerciseId] && <p className="well small mt2 wrap"><Icon name="settings" size={16} style={{display: 'inline', verticalAlign: '-3px', marginRight: 6}}/>{gym.machines[item.exerciseId]}</p>}

      {load && <button className="mt4 barbell-box" onClick={() => setSheet('plates')}>
        <span className="sr-only">Раскладка блинов, </span>
        <Barbell plates={load.plates} rest={load.rest}/>
        <div className="caption center">{load.plates.length ? `на сторону: ${load.plates.map(p => fmt(p)).join(' + ')}` : 'пустой гриф'}{!load.possible ? ` · не хватает ${fmt(load.rest)} кг` : ''}</div>
      </button>}

      <div className="dials">
        {isTimed ? <Stopwatch key={watchKey + (set.done ? ':done' : '')} storageKey={watchKey} value={seconds} target={item.seconds} onChange={v => patch({seconds: v})}/>
          : <>
            <Dial label={isAssisted ? 'Противовес' : mode === 'body' ? 'Доп. вес' : 'Вес'} unit="кг" value={weight} step={step} decimal
              quick={[...new Set([lastSet?.weight, tip?.weight, prior.weight || undefined].filter((x): x is number => !!x))].slice(0, 3)} onChange={v => patch({weight: v})}/>
            <Dial label="Повторения" value={reps} step={1} onChange={v => patch({reps: v})}/>
          </>}
      </div>
      {mode === 'cardio' && <div className="mt4" style={{display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12}}>
        <NumberField label="Дистанция" unit="км" decimal value={set.distance} onChange={v => patch({distance: v})}/>
        <NumberField label="Пульс" unit="уд/мин" value={set.pulse} onChange={v => patch({pulse: v})}/>
        <NumberField label="Наклон" unit="%" decimal value={set.incline} onChange={v => patch({incline: v})}/>
        <NumberField label="Сопротивление" value={set.resistance} onChange={v => patch({resistance: v})}/>
      </div>}

      {!isTimed && <>
        <div className="hint">
          {lastSet ? <span>Прошлый раз <b>{setLabel(item, lastSet)}</b></span> : <span>{previous ? 'В прошлый раз такого подхода не было' : 'Первое выполнение'}</span>}
          {tip && tip.weight !== weight ? <button className="btn sm" onClick={() => patch({weight: tip.weight})}>{tip.increase ? 'Попробуй' : 'Держи'} {fmt(tip.weight)} кг</button>
            : lastSet && (lastSet.weight !== weight || lastSet.reps !== reps) ? <button className="btn sm" onClick={() => patch({weight: lastSet.weight, reps: lastSet.reps})}>Повторить</button>
            : prior.weight > 0 && !isAssisted ? <span className="caption">рекорд {fmt(prior.weight)} кг</span> : null}
        </div>
        {kind !== 'warmup' && <div className="rir" role="group" aria-label="Запас повторов">
          <span className="label">Запас повторов</span>
          {[0, 1, 2, 3, 4].map(n => <button key={n} aria-pressed={set.rir === n} aria-label={n === 4 ? '4 и больше' : String(n)}
            onClick={() => patch({rir: set.rir === n ? undefined : n})}>{n === 4 ? '4+' : n}</button>)}
        </div>}
      </>}
    </div>

    <div className="live-foot">
      {resting && <div className={'rest' + (over ? ' over' : '')} style={{'--p': progress} as React.CSSProperties} role="timer" aria-label={over ? 'Отдых закончился' : `Отдых, осталось ${fmtClock(left)}`}>
        <span className="num">{over ? 'Пора' : fmtClock(left)}</span>
        <span className="grow trunc"><small>{over ? 'отдых закончился' : 'отдых'}</small>
          <small className="trunc">{upcoming && upcoming[0] !== i ? 'далее: ' + items[upcoming[0]].name : `подход ${s + 1} из ${item.sets.length}`}</small></span>
        {!over && <><button onClick={() => adjustRest(user.id, -15)} aria-label="Минус 15 секунд">−15</button>
          <button onClick={() => adjustRest(user.id, 30)} aria-label="Плюс 30 секунд">+30</button></>}
        <button onClick={() => stopRest(user.id)} aria-label="Убрать таймер"><Icon name="close" size={20}/></button>
      </div>}
      {allDone ? <div className="btn-row">
        <button className="btn lg" style={{flex: '0 0 auto'}} onClick={() => setSheet('add')} aria-label="Добавить упражнение"><Icon name="plus"/></button>
        <button className="btn good lg" onClick={finish}><Icon name="check" size={24}/>Завершить тренировку</button>
      </div> : set.done ? <div className="btn-row">
        <button className="btn lg" onClick={() => { unlogSet(store, workout.id, i, s); stopRest(user.id) }}><Icon name="undo"/>Исправить</button>
        <button className="btn primary lg" onClick={() => setCursor(nextStep(items, valid) || valid)}>К следующему<Icon name="next"/></button>
      </div> : <button className="btn primary lg wide" style={{minHeight: 68, fontSize: 20}} onClick={record}><Icon name="check" size={26} strokeWidth={2.4}/>Записать подход</button>}
    </div>

    {sheet === 'menu' && <Sheet title={item.name} onClose={() => setSheet(null)}>
      <div className="list">
        <Row icon="history" title="История упражнения" sub={previous ? 'Прошлые подходы и график' : 'Пока пусто'} onClick={() => setSheet('history')}/>
        <Row icon="info" title="Техника" sub="Фото фаз и видео" onClick={() => setSheet('technique')}/>
        <Row icon="swap" title="Заменить упражнение" sub="Тренажёр занят или хочется другое" onClick={() => setSheet('replace')}/>
        <Row icon="layers" title="Тип подхода" sub={KIND_LABEL[kind]} onClick={() => setSheet('kind')}/>
        <Row icon="timer" title="Отдых после подхода" sub={`${item.rest ?? training.rest ?? 90} с${item.rest == null ? ' · общий' : ''}`} onClick={() => setSheet('rest')}/>
        {!isTimed && <Row icon="barbell" title="Шаг веса" sub={`${fmt(step)} кг`} onClick={() => setSheet('step')}/>}
        {!isTimed && <Row icon="target" title="Калькулятор блинов" onClick={() => setSheet('plates')}/>}
        <Row icon="note" title="Заметка к упражнению" sub={item.note || 'Например: локти ближе, пауза внизу'} onClick={() => setSheet('note')}/>
        <Row icon="settings" title="Настройки тренажёра" sub={gym.machines[item.exerciseId] || `Сиденье, упоры — запомнится для зала «${gym.name}»`} onClick={() => setSheet('machine')}/>
        <Row icon="undo" title="Сделать позже" sub="Перенести упражнение в конец" onClick={() => { setSheet(null); defer() }} chevron={false}/>
        <Row icon="trash" title="Убрать из тренировки" onClick={() => { setSheet(null); removeItem() }} chevron={false}/>
      </div>
      <div className="list mt4">
        <Row icon="plus" title="Добавить упражнение" onClick={() => setSheet('add')}/>
        <Row icon="check" title="Завершить тренировку" sub={`${done} из ${total} подходов`} onClick={() => { if (allDone) { setSheet(null); finish() } else setSheet('finish') }} chevron={false}/>
        <Row icon="close" title="Отменить тренировку" sub="Удалить без сохранения" onClick={() => setSheet('cancel')} chevron={false}/>
      </div>
    </Sheet>}
    {sheet === 'history' && <HistorySheet item={item} excludeId={workout.id} onClose={() => setSheet(null)}/>}
    {sheet === 'technique' && <TechniqueSheet name={item.name} onClose={() => setSheet(null)}/>}
    {sheet === 'plates' && <PlateSheet weight={weight || 0} onClose={() => setSheet(null)}/>}
    {sheet === 'add' && <Picker onClose={() => setSheet(null)} onPick={names => { addExercise(store, workout.id, names); setCursor([items.length, 0]) }}/>}
    {sheet === 'replace' && <Sheet title="Чем заменить" onClose={() => setSheet(null)} footer={<button className="btn wide" onClick={() => setSheet('catalog')}><Icon name="search" size={20}/>Весь каталог</button>}>
      <p className="muted small">Похожие упражнения на ту же группу мышц с учётом оборудования зала «{gym.name}». Выполненные подходы останутся под прежним названием.</p>
      {candidates.length ? <div className="list mt4">{candidates.map(c => <Row key={c.name} title={c.name} sub={lookup(c.name)?.primary} chevron={false}
        onClick={() => { replace(c.name); setSheet(null) }}/>)}</div> : <p className="mt4">Подходящих замен не нашлось — выбери из каталога.</p>}
    </Sheet>}
    {sheet === 'catalog' && <Picker title="Чем заменить" multiple={false} onClose={() => setSheet(null)} onPick={([name]) => replace(name)}/>}
    {sheet === 'kind' && <Sheet title="Тип подхода" onClose={() => setSheet(null)}>
      <div className="list">{(Object.keys(KIND_LABEL) as SetKind[]).map(k => <Row key={k} title={KIND_LABEL[k]} chevron={false}
        sub={{work: 'Идёт в рекорды и подсказки веса', warmup: 'Не учитывается в тоннаже и рекордах', drop: 'Сразу после рабочего, с меньшим весом', failure: 'Рабочий подход до отказа'}[k]}
        right={kind === k ? <Icon name="check" className="good"/> : undefined} onClick={() => { patch({kind: k === 'work' ? undefined : k}); setSheet(null) }}/>)}</div>
      <button className="btn wide mt4" onClick={() => { addSet(store, workout.id, i, 'drop'); setSheet(null); toast('Дроп-сет добавлен в конец упражнения') }}>Добавить дроп-сет</button>
    </Sheet>}
    {sheet === 'rest' && <Sheet title="Отдых после подхода" onClose={() => setSheet(null)}>
      <div className="chips wrap">{[30, 45, 60, 90, 120, 150, 180, 240, 300].map(v => <button key={v} className="chip" style={{minHeight: 48, padding: '0 18px', fontSize: 16}} aria-pressed={(item.rest ?? -1) === v}
        onClick={() => { editWorkout(store, workout.id, w => { w.items[i].rest = v }); setSheet(null) }}>{v < 60 ? v + ' с' : fmtClock(v)}</button>)}</div>
      <button className="btn wide mt4" onClick={() => { editWorkout(store, workout.id, w => { delete w.items[i].rest }); setSheet(null) }}>Как в настройках ({training.rest ?? 90} с)</button>
      <p className="caption mt4">Действует на это упражнение в этой тренировке. Постоянное значение задаётся в программе.</p>
    </Sheet>}
    {sheet === 'step' && <Sheet title="Шаг веса" onClose={() => setSheet(null)}>
      <Seg label="Шаг веса" value={step} onChange={v => { void setPref(store, 'training', {steps: {...training.steps, [item.exerciseId]: v}}); setSheet(null) }}
        options={[[0.5, '0,5'], [1, '1'], [1.25, '1,25'], [2, '2'], [2.5, '2,5'], [5, '5']]}/>
      <p className="caption mt4">Насколько меняется вес кнопками «+» и «−» и на сколько предлагается прибавка. Запоминается для этого упражнения.</p>
    </Sheet>}
    {sheet === 'note' && <TextSheet title="Заметка к упражнению" value={item.note || ''} placeholder="Что помнить в следующий раз"
      onClose={() => setSheet(null)} onSave={text => editWorkout(store, workout.id, w => { if (text) w.items[i].note = text; else delete w.items[i].note })}/>}
    {sheet === 'machine' && <TextSheet title="Настройки тренажёра" value={gym.machines[item.exerciseId] || ''} placeholder="Сиденье 4, спинка 2, упор для ног 7"
      onClose={() => setSheet(null)} onSave={text => {
        const list = gyms.list?.length ? structuredClone(gyms.list) : [gym]
        const target = list[gyms.current || 0] || list[0]
        if (text) target.machines[item.exerciseId] = text; else delete target.machines[item.exerciseId]
        void setPref(store, 'gyms', {list, current: gyms.current || 0})
      }}/>}
    {sheet === 'finish' && <Confirm title="Завершить тренировку?" action="Завершить" onClose={() => setSheet(null)} onConfirm={finish}
      text={`Сделано ${done} из ${total} подходов. Невыполненные подходы в историю не попадут.`}/>}
    {sheet === 'cancel' && <Confirm title="Отменить тренировку?" action="Отменить тренировку" danger onClose={() => setSheet(null)}
      text={done ? `Записанные подходы (${done}) будут удалены. Чтобы сохранить сделанное, заверши тренировку.` : 'Тренировка будет удалена.'}
      onConfirm={() => { stopRest(user.id); void deleteWorkout(store, workout.id) }}/>}
  </div>
}

export function TextSheet({title, value, placeholder, onSave, onClose}: {title: string; value: string; placeholder?: string; onSave: (text: string) => void; onClose: () => void}) {
  const [text, setText] = useState(value)
  return <Sheet title={title} onClose={onClose} footer={<button className="btn primary wide" onClick={() => { onSave(text.trim().slice(0, 2000)); onClose() }}>Сохранить</button>}>
    <textarea className="textarea" autoFocus value={text} placeholder={placeholder} maxLength={2000} onChange={event => setText(event.target.value)} aria-label={title}/>
  </Sheet>
}
