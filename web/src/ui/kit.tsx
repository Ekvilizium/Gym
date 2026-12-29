// Библиотека компонентов Gym Next.
import {useCallback, useEffect, useId, useRef, useState, useSyncExternalStore, type ReactNode} from 'react'
import {createPortal} from 'react-dom'
import {Icon, type IconName} from './icons'

// ── Форматирование ─────────────────────────────────────────────────────────────────────
const nf = new Intl.NumberFormat('ru-RU', {maximumFractionDigits: 2})
const nf0 = new Intl.NumberFormat('ru-RU', {maximumFractionDigits: 0})
/** 62.5 → «62,5»; undefined → «—». */
export const fmt = (n: number | undefined | null) => (n == null || !Number.isFinite(n) ? '—' : nf.format(n))
export const fmt0 = (n: number) => nf0.format(Math.round(n))
/** Тоннаж: до 10 т — в кг, дальше — в тоннах с одним знаком. */
export function fmtVolume(kg: number): [string, string] {
  return kg >= 10000 ? [new Intl.NumberFormat('ru-RU', {maximumFractionDigits: 1}).format(kg / 1000), 'т'] : [fmt0(kg), 'кг']
}
export const fmtClock = (seconds: number) => {
  const s = Math.max(0, Math.round(seconds))
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60)
  return (h ? h + ':' + String(m).padStart(2, '0') : String(m)) + ':' + String(s % 60).padStart(2, '0')
}
export const fmtDuration = (minutes: number) => (minutes >= 60 ? `${Math.floor(minutes / 60)} ч ${minutes % 60} мин` : `${minutes} мин`)
const dayMonth = new Intl.DateTimeFormat('ru-RU', {day: 'numeric', month: 'long', timeZone: 'UTC'})
const dayMonthShort = new Intl.DateTimeFormat('ru-RU', {day: 'numeric', month: 'short', timeZone: 'UTC'})
const full = new Intl.DateTimeFormat('ru-RU', {weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC'})
const withYear = new Intl.DateTimeFormat('ru-RU', {day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC'})
const at = (date: string) => new Date(date + 'T00:00:00Z')
/** «29 декабря»; для другого года — с годом. Никогда не показываем 2026-12-29. */
export const fmtDate = (date: string, now = new Date()) => (date.slice(0, 4) === String(now.getFullYear()) ? dayMonth : withYear).format(at(date))
export const fmtDateShort = (date: string) => dayMonthShort.format(at(date)).replace('.', '')
export const fmtDateFull = (date: string) => full.format(at(date))
export function fmtAgo(date: string, today: string) {
  const days = Math.round((Date.parse(today) - Date.parse(date)) / 86400000)
  if (days <= 0) return 'сегодня'
  if (days === 1) return 'вчера'
  if (days < 7) return `${days} ${plural(days, 'день', 'дня', 'дней')} назад`
  return fmtDate(date)
}
export function plural(n: number, one: string, few: string, many: string) {
  const a = Math.abs(n) % 100, b = a % 10
  return a > 10 && a < 20 ? many : b === 1 ? one : b >= 2 && b <= 4 ? few : many
}
export const count = (n: number, one: string, few: string, many: string) => `${fmt(n)} ${plural(n, one, few, many)}`

export function haptic(pattern: number | number[] = 10) {
  try { navigator.vibrate?.(pattern) } catch { /* не поддерживается */ }
}

// ── Лист (нижняя панель на телефоне, диалог на широком экране) ─────────────────────────
const sheetStack: object[] = []

export function Sheet({title, onClose, children, footer, full, tools}: {
  title: ReactNode; onClose: () => void; children: ReactNode; footer?: ReactNode; full?: boolean; tools?: ReactNode
}) {
  const ref = useRef<HTMLDivElement>(null)
  const label = useId()
  // onClose держим в ref: эффект выполняется один раз, фокус не перехватывается при каждой перерисовке.
  const close = useRef(onClose)
  close.current = onClose
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null
    const token = {}
    sheetStack.push(token)
    const key = (event: KeyboardEvent) => {
      if (sheetStack[sheetStack.length - 1] !== token) return          // реагирует только верхний лист
      if (event.key === 'Escape') { event.stopImmediatePropagation(); close.current() }
      if (event.key !== 'Tab' || !ref.current) return
      const nodes = ref.current.querySelectorAll<HTMLElement>('button:not([disabled]),[href],input,select,textarea,[tabindex]:not([tabindex="-1"])')
      if (!nodes.length) return
      const first = nodes[0], last = nodes[nodes.length - 1]
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus() }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus() }
    }
    document.addEventListener('keydown', key, true)
    const overflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    ref.current?.focus()
    return () => {
      sheetStack.splice(sheetStack.indexOf(token), 1)
      document.removeEventListener('keydown', key, true); document.body.style.overflow = overflow; previous?.focus?.()
    }
  }, [])
  return createPortal(
    <div className="scrim" onPointerDown={event => { if (event.target === event.currentTarget) onClose() }}>
      <div className={'sheet' + (full ? ' full' : '')} role="dialog" aria-modal="true" aria-labelledby={label} ref={ref} tabIndex={-1}>
        <div className="sheet-head">
          <h2 className="h2 grow" id={label}>{title}</h2>
          {tools}
          <button className="icon-btn" onClick={onClose} aria-label="Закрыть"><Icon name="close"/></button>
        </div>
        <div className="sheet-body">{children}</div>
        {footer && <div className="sheet-foot">{footer}</div>}
      </div>
    </div>, document.body)
}

export function Confirm({title, text, action, danger, onConfirm, onClose}: {
  title: string; text?: ReactNode; action: string; danger?: boolean; onConfirm: () => void; onClose: () => void
}) {
  return <Sheet title={title} onClose={onClose} footer={
    <div className="btn-row">
      <button className="btn" onClick={onClose}>Отмена</button>
      <button className={'btn ' + (danger ? 'danger' : 'primary')} onClick={() => { onConfirm(); onClose() }}>{action}</button>
    </div>}>
    {text && <p className="muted">{text}</p>}
  </Sheet>
}

// ── Уведомления с отменой ──────────────────────────────────────────────────────────────
type Toast = {id: number; text: string; action?: string; run?: () => void}
let toasts: Toast[] = [], toastId = 0
const toastListeners = new Set<() => void>()
const emitToasts = () => toastListeners.forEach(listener => listener())
export function toast(text: string, action?: string, run?: () => void, ms = action ? 6000 : 3200) {
  const id = ++toastId
  toasts = [...toasts.slice(-2), {id, text, action, run}]
  emitToasts()
  setTimeout(() => { toasts = toasts.filter(t => t.id !== id); emitToasts() }, ms)
}
export function Toasts() {
  const list = useSyncExternalStore(listener => { toastListeners.add(listener); return () => { toastListeners.delete(listener) } }, () => toasts)
  return createPortal(<div className="toasts" role="status" aria-live="polite">
    {list.map(t => <div className="toast" key={t.id}>
      <span className="grow">{t.text}</span>
      {t.action && <button onClick={() => { t.run?.(); toasts = toasts.filter(x => x.id !== t.id); emitToasts() }}>{t.action}</button>}
    </div>)}
  </div>, document.body)
}

// ── Мелкие элементы ────────────────────────────────────────────────────────────────────
export function Seg<T extends string | number>({value, options, onChange, label}: {
  value: T; options: readonly (readonly [T, string])[]; onChange: (value: T) => void; label: string
}) {
  return <div className="seg" role="group" aria-label={label}>
    {options.map(([key, text]) => <button key={String(key)} aria-pressed={value === key} onClick={() => onChange(key)}>{text}</button>)}
  </div>
}
export function Switch({checked, onChange, label}: {checked: boolean; onChange: (value: boolean) => void; label: string}) {
  return <button className="switch" role="switch" aria-checked={checked} aria-label={label} onClick={() => onChange(!checked)}/>
}
export function Empty({icon, title, text, children}: {icon: IconName; title: string; text?: string; children?: ReactNode}) {
  return <div className="empty"><Icon name={icon} size={40}/><h3 className="h3">{title}</h3>{text && <p>{text}</p>}{children}</div>
}
export function Row({icon, title, sub, right, onClick, chevron = !!onClick}: {
  icon?: IconName; title: ReactNode; sub?: ReactNode; right?: ReactNode; onClick?: () => void; chevron?: boolean
}) {
  const body = <>
    {icon && <span className="item-icon"><Icon name={icon} size={22}/></span>}
    <span className="grow"><span className="item-title wrap" style={{display: 'block'}}>{title}</span>{sub && <span className="item-sub" style={{display: 'block'}}>{sub}</span>}</span>
    {right}
    {chevron && <Icon name="next" size={20} className="chev"/>}
  </>
  return onClick ? <button className="item" onClick={onClick}>{body}</button> : <div className="item">{body}</div>
}
export function Stat({value, unit, label, delta}: {value: ReactNode; unit?: string; label: string; delta?: ReactNode}) {
  return <div className="stat"><div className="stat-value">{value}{unit && <small>{unit}</small>}</div><div className="stat-label">{label}</div>{delta}</div>
}
export function Delta({now, before, unit = '', invert}: {now: number; before: number; unit?: string; invert?: boolean}) {
  if (!before && !now) return null
  const diff = now - before
  if (!before) return <div className="delta dim">нет данных для сравнения</div>
  const up = diff > 0, flat = Math.abs(diff) < 1e-9
  return <div className={'delta ' + (flat ? 'dim' : up !== !!invert ? 'good' : 'bad')}>
    {flat ? 'без изменений' : `${up ? '+' : '−'}${fmt(Math.abs(Math.round(diff * 10) / 10))}${unit}`}
  </div>
}

// ── Диски ──────────────────────────────────────────────────────────────────────────────
export function plateColor(kg: number) {
  return kg >= 25 ? 'var(--plate-25)' : kg >= 20 ? 'var(--plate-20)' : kg >= 15 ? 'var(--plate-15)' : kg >= 10 ? 'var(--plate-10)'
    : kg >= 5 ? 'var(--plate-5)' : kg >= 2 ? 'var(--plate-2)' : 'var(--plate-1)'
}
const plateHeight = (kg: number) => (kg >= 20 ? 60 : kg >= 15 ? 54 : kg >= 10 ? 46 : kg >= 5 ? 36 : kg >= 2 ? 28 : 22)
const plateWidth = (kg: number) => (kg >= 10 ? 13 : kg >= 5 ? 10 : 7)
/** Штанга с дисками на обе стороны. Диски нарисованы по раскладке на одну сторону. */
export function Barbell({plates, rest, scale = 1}: {plates: number[]; rest?: number; scale?: number}) {
  const side = (reverse: boolean) => (reverse ? [...plates].reverse() : plates).map((kg, i) =>
    <i key={i} className="p" style={{background: plateColor(kg), height: plateHeight(kg) * scale, width: plateWidth(kg) * scale}}/>)
  return <div className="barbell" role="img" aria-label={plates.length ? `На сторону: ${plates.map(p => fmt(p)).join(' + ')} кг` + (rest ? `, не хватает ${fmt(rest)} кг` : '') : 'Пустой гриф'}>
    <i className="bar"/><i className="sleeve"/>{side(true)}<i className="bar mid"/>{side(false)}<i className="sleeve"/><i className="bar"/>
  </div>
}

// ── Цифровая клавиатура ────────────────────────────────────────────────────────────────
/** Своя клавиатура вместо системной: не сдвигает экран, крупные клавиши, запятая для дробных. */
export function Numpad({title, unit, value, decimal = true, quick, onDone, onClose}: {
  title: string; unit?: string; value?: number; decimal?: boolean; quick?: number[]; onDone: (value: number | undefined) => void; onClose: () => void
}) {
  const [text, setText] = useState('')
  const [fresh, setFresh] = useState(true)        // первое нажатие заменяет исходное значение
  const shown = fresh ? (value == null ? '' : String(value).replace('.', ',')) : text
  const press = useCallback((key: string) => {
    haptic(5)
    setFresh(false)
    setText(current => {
      const base = fresh ? '' : current
      if (key === '⌫') return fresh ? '' : base.slice(0, -1)
      if (key === ',') return !decimal || base.includes(',') ? base : (base || '0') + ','
      if (base.replace(',', '').length >= 6) return base
      if (base.includes(',') && base.split(',')[1].length >= 2) return base
      return base === '0' ? key : base + key
    })
  }, [fresh, decimal])
  const result = () => { const n = Number(shown.replace(',', '.')); return shown === '' || !Number.isFinite(n) ? undefined : n }
  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      if (/^\d$/.test(event.key)) press(event.key)
      else if (event.key === ',' || event.key === '.') press(',')
      else if (event.key === 'Backspace') { event.preventDefault(); press('⌫') }   // иначе WebKit уходит «назад» по истории
      else if (event.key === 'Enter') { event.preventDefault(); onDone(result()); onClose() }
    }
    document.addEventListener('keydown', key)
    return () => document.removeEventListener('keydown', key)
  })
  return <Sheet title={title} onClose={onClose} footer={
    <button className="btn primary lg wide" onClick={() => { onDone(result()); onClose() }}>Готово</button>}>
    <div className="pad-display" aria-live="polite">{shown || <span className="dim">0</span>}{unit && <small>{unit}</small>}</div>
    {quick && <div className="pad-quick">{quick.map(q =>
      <button key={q} onClick={() => { setFresh(false); setText(String(q).replace('.', ',')) }}>{fmt(q)}</button>)}</div>}
    <div className="pad">
      {['1', '2', '3', '4', '5', '6', '7', '8', '9', decimal ? ',' : '', '0', '⌫'].map((key, i) => key
        ? <button key={i} onClick={() => press(key)} aria-label={key === '⌫' ? 'Стереть' : key === ',' ? 'Запятая' : key}>{key}</button>
        : <span key={i}/>)}
    </div>
  </Sheet>
}

// ── Графики (SVG, без библиотек) ───────────────────────────────────────────────────────
export type Point = {x: string; y: number; mark?: boolean; label?: string}
const niceMax = (value: number) => {
  if (value <= 0) return 1
  const power = 10 ** Math.floor(Math.log10(value)), unit = value / power
  return (unit <= 1 ? 1 : unit <= 2 ? 2 : unit <= 2.5 ? 2.5 : unit <= 5 ? 5 : 10) * power
}
/** Линейный график с выбором точки касанием. Ось Y начинается не с нуля, чтобы видеть динамику. */
/** Ширина контейнера: графики рисуются в реальных пикселях, поэтому текст не растягивается на широком экране. */
function useWidth<T extends Element>(fallback = 340) {
  const [node, ref] = useState<T | null>(null)
  const [width, setWidth] = useState(fallback)
  useEffect(() => {
    if (!node || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(entries => { const w = Math.round(entries[0].contentRect.width); if (w > 0) setWidth(w) })
    observer.observe(node)
    return () => observer.disconnect()
  }, [node])
  return [ref, width] as const
}

export function LineChart({points, unit = '', height = 180, format = fmt}: {points: Point[]; unit?: string; height?: number; format?: (n: number) => string}) {
  const [active, setActive] = useState<number | null>(null)
  const ref = useRef<SVGSVGElement>(null)
  const [box, W] = useWidth<HTMLDivElement>()
  if (!points.length) return <p className="caption" style={{padding: '24px 0'}}>Пока нет данных для графика.</p>
  const H = height, L = 8, R = 8, T = 14, B = 24
  const ys = points.map(p => p.y)
  const lo = Math.min(...ys), hi = Math.max(...ys)
  const pad = (hi - lo || hi || 1) * 0.18
  const min = Math.max(0, lo - pad), max = hi + pad
  const px = (i: number) => L + (points.length === 1 ? (W - L - R) / 2 : (i * (W - L - R)) / (points.length - 1))
  const py = (y: number) => T + (1 - (y - min) / (max - min || 1)) * (H - T - B)
  const path = points.map((p, i) => `${i ? 'L' : 'M'}${px(i).toFixed(1)} ${py(p.y).toFixed(1)}`).join(' ')
  const pick = (clientX: number) => {
    const box = ref.current!.getBoundingClientRect()
    const x = ((clientX - box.left) / box.width) * W
    let best = 0
    points.forEach((_, i) => { if (Math.abs(px(i) - x) < Math.abs(px(best) - x)) best = i })
    setActive(best)
  }
  const shown = active ?? points.length - 1
  return <div ref={box}>
    <div className="chart-tip">
      <span><b className="num" style={{fontSize: 26, color: 'var(--ink)'}}>{format(points[shown].y)}</b> {unit}{points[shown].mark && <span className="tag gold" style={{marginLeft: 8}}>рекорд</span>}</span>
      <span>{points[shown].label || fmtDate(points[shown].x)}</span>
    </div>
    <svg ref={ref} className="chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`График: ${points.length} точек, от ${format(lo)} до ${format(hi)} ${unit}`}
      onPointerDown={e => pick(e.clientX)} onPointerMove={e => { if (e.buttons || e.pointerType === 'mouse') pick(e.clientX) }} onPointerLeave={() => setActive(null)} style={{touchAction: 'pan-y'}}>
      {[0, 0.5, 1].map(f => <line key={f} className="grid" x1={L} x2={W - R} y1={T + f * (H - T - B)} y2={T + f * (H - T - B)}/>)}
      {points.length > 1 && <path className="area" d={`${path} L${px(points.length - 1)} ${H - B} L${px(0)} ${H - B} Z`}/>}
      <path className="line" d={path}/>
      {active !== null && <line className="cursor" x1={px(shown)} x2={px(shown)} y1={T} y2={H - B}/>}
      {points.map((p, i) => (points.length <= 24 || p.mark || i === shown) &&
        <circle key={i} className={'pt' + (p.mark ? ' pr' : '')} cx={px(i)} cy={py(p.y)} r={i === shown ? 5.5 : p.mark ? 4.5 : 3.5}/>)}
      <text x={L} y={H - 4}>{fmtDateShort(points[0].x)}</text>
      {points.length > 1 && <text x={W - R} y={H - 4} textAnchor="end">{fmtDateShort(points[points.length - 1].x)}</text>}
    </svg>
  </div>
}

/** Столбцы по периодам; последний столбец — текущий период. */
export function BarChart({bars, unit = '', height = 150, format = fmt0}: {bars: {label: string; value: number; title?: string}[]; unit?: string; height?: number; format?: (n: number) => string}) {
  const [active, setActive] = useState<number | null>(null)
  const [box, W] = useWidth<HTMLDivElement>()
  if (!bars.some(b => b.value > 0)) return <p className="caption" style={{padding: '24px 0'}}>Пока нет данных для графика.</p>
  const H = height, B = 22, T = 6
  const every = Math.max(1, Math.ceil((bars.length * 58) / W))            // подпись занимает около 58px
  const max = niceMax(Math.max(...bars.map(b => b.value)))
  const slot = W / bars.length, width = Math.min(34, slot * 0.66)
  const shown = active ?? bars.length - 1
  return <div ref={box}>
    <div className="chart-tip"><span><b className="num" style={{fontSize: 26, color: 'var(--ink)'}}>{format(bars[shown].value)}</b> {unit}</span><span>{bars[shown].title || bars[shown].label}</span></div>
    <svg className="chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Столбчатый график, ${bars.length} периодов`}>
      <line className="grid" x1={0} x2={W} y1={H - B} y2={H - B}/>
      {bars.map((bar, i) => {
        const h = Math.max(bar.value > 0 ? 3 : 0, (bar.value / max) * (H - B - T))
        return <g key={i} onPointerEnter={() => setActive(i)} onPointerDown={() => setActive(i)} onPointerLeave={() => setActive(null)}>
          <rect x={i * slot} y={0} width={slot} height={H} fill="transparent"/>
          <rect className={'bar' + (i === shown ? ' on' : '')} x={i * slot + (slot - width) / 2} y={H - B - h} width={width} height={h} rx={3}/>
          {(bars.length - 1 - i) % every === 0 && <text x={i * slot + slot / 2} y={H - 5} textAnchor="middle">{bar.label}</text>}
        </g>
      })}
    </svg>
  </div>
}

export function HBar({label, value, max, sub, right}: {label: string; value: number; max: number; sub?: number; right?: ReactNode}) {
  return <div className="hbar">
    <span className="trunc">{label}</span>
    <span className="track" style={{display: 'flex'}}>
      <span className="fill" style={{width: (max ? (value / max) * 100 : 0) + '%'}}/>
      {!!sub && <span className="fill sub" style={{width: (max ? (sub / max) * 100 : 0) + '%', borderRadius: 0}}/>}
    </span>
    <span className="num">{right ?? fmt(Math.round(value * 10) / 10)}</span>
  </div>
}

/** Кольцо прогресса: цель недели, таймер. */
export function Ring({value, size = 64, stroke = 7, children, color = 'var(--action)'}: {value: number; size?: number; stroke?: number; children?: ReactNode; color?: string}) {
  const r = (size - stroke) / 2, c = 2 * Math.PI * r
  return <div style={{position: 'relative', width: size, height: size, flex: 'none'}}>
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} style={{transform: 'rotate(-90deg)'}} aria-hidden="true">
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--well)" strokeWidth={stroke}/>
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={color} strokeWidth={stroke} strokeLinecap="round"
        strokeDasharray={c} strokeDashoffset={c * (1 - Math.max(0, Math.min(1, value)))} style={{transition: 'stroke-dashoffset var(--t-sheet) var(--ease)'}}/>
    </svg>
    <div style={{position: 'absolute', inset: 0, display: 'grid', placeItems: 'center'}}>{children}</div>
  </div>
}

/** Числовое поле, открывающее свою клавиатуру. */
export function NumberField({label, value, unit, decimal, onChange, placeholder = '—'}: {
  label: string; value?: number; unit?: string; decimal?: boolean; onChange: (value: number | undefined) => void; placeholder?: string
}) {
  const [open, setOpen] = useState(false)
  const id = useId()
  // Подпись связана с кнопкой: скринридер читает «Вес 82,5 кг», а не одно число без названия поля.
  return <div className="field">
    <span id={id + 'l'}>{label}</span>
    <button className="input row-b" style={{textAlign: 'left'}} id={id + 'b'} aria-labelledby={`${id}l ${id}b`} onClick={() => setOpen(true)}>
      <span className={value == null ? 'dim' : 'num'} style={{fontSize: value == null ? 16 : 20, fontWeight: 600}}>{value == null ? placeholder : fmt(value)}</span>
      {unit && <span className="dim small">{unit}</span>}
    </button>
    {open && <Numpad title={label} unit={unit} value={value} decimal={decimal} onDone={onChange} onClose={() => setOpen(false)}/>}
  </div>
}

/** Раскрывающийся блок без аккордеонной «простыни»: заголовок-строка и содержимое. */
export function Disclosure({title, sub, children, open: initial = false}: {title: ReactNode; sub?: ReactNode; children: ReactNode; open?: boolean}) {
  const [open, setOpen] = useState(initial)
  return <div>
    <button className="row-b" style={{width: '100%', minHeight: 48, textAlign: 'left'}} aria-expanded={open} onClick={() => setOpen(!open)}>
      <span><span className="item-title">{title}</span>{sub && <span className="item-sub" style={{display: 'block'}}>{sub}</span>}</span>
      <Icon name={open ? 'up' : 'down'} size={20} className="dim"/>
    </button>
    {open && <div style={{paddingBottom: 12}}>{children}</div>}
  </div>
}
