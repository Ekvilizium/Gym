import {useEffect, useId, useLayoutEffect, useRef, useState} from 'react';
import type {ComponentPropsWithRef, HTMLAttributes, PointerEvent, ReactNode} from 'react';
import {flushSync} from 'react-dom';
import {Icon} from './icons';
import type {IconName} from './icons';
import './tokens.css';
import './components.css';

export function Button({tone = 'secondary', icon, className = '', children, ...props}: ComponentPropsWithRef<'button'> & {tone?: 'primary' | 'secondary' | 'quiet'; icon?: IconName}) {
  return <button type="button" className={`gym-button gym-button--${tone} ${className}`} {...props}>
    {icon && <Icon name={icon}/>}{children}
  </button>;
}

export function Card({className = '', ...props}: HTMLAttributes<HTMLDivElement>) {
  return <div className={'gym-card ' + className} {...props}/>;
}

export function RollingValue({value, direction = 1}: {value: string | number; direction?: number}) {
  const previous = useRef(value);
  const inner = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    if (value === previous.current) return;
    previous.current = value;
    const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const entry = reduced ? {opacity:.3} : {opacity:.3,transform:`translateY(${direction * 65}%)`};
    const animation = inner.current?.animate([entry,reduced ? {opacity:1} : {opacity:1,transform:'none'}],{duration:reduced ? 120 : 220,easing:'cubic-bezier(.2,.8,.2,1)'});
    return () => animation?.cancel();
  },[value,direction]);
  return <span className="gym-rolling" aria-hidden="true"><span ref={inner}>{value}</span></span>;
}

type StepperProps = {label: string; value: string; onChange: (value: string) => void; step: number; min: number; unit?: string};
const localized = (n: number) => n.toLocaleString('ru-RU');

export function Stepper({label, value, onChange, step, min, unit}: StepperProps) {
  const id = useId();
  const [direction, setDirection] = useState(1);
  const adjust = (change: number) => {
    setDirection(change);
    onChange(String(Math.max(min, Number((Number(value || 0) + change * step).toFixed(4)))));
  };
  return <div className="gym-stepper">
    <label htmlFor={id}>{label}</label>
    <div className="gym-stepper-value">
      <RollingValue value={value === '' ? '—' : value.replace('.', ',')} direction={direction}/>
      {unit && <span className="gym-stepper-unit" aria-hidden="true">{unit}</span>}
      <input id={id} type="number" inputMode={min === 0 ? 'decimal' : 'numeric'} step={min === 0 ? 'any' : 1} min={min} value={value} onChange={event => onChange(event.target.value)}/>
    </div>
    <div className="gym-stepper-controls">
      <Button icon="minus" aria-label={`Уменьшить ${label.toLowerCase()}`} onClick={() => adjust(-1)}><span>{localized(step)}</span></Button>
      <Button icon="plus" aria-label={`Увеличить ${label.toLowerCase()}`} onClick={() => adjust(1)}><span>{localized(step)}</span></Button>
    </div>
  </div>;
}

export function Check({animated = false}: {animated?: boolean}) {
  const id = useId();
  return <svg className="gym-icon" aria-hidden="true" viewBox="0 0 24 24">
    <clipPath id={id}><rect width="24" height="24" className={animated ? 'gym-draw' : undefined}/></clipPath>
    <path d="m4.5 12 5 5 10-10" clipPath={`url(#${id})`}/>
  </svg>;
}

export function Chip({state = 'pending', children, animated = false, title}: {state?: 'pending'|'current'|'done'|'record'; children: ReactNode; animated?: boolean; title?: string}) {
  return <span className={`gym-chip gym-chip--${state}${animated ? ' gym-chip--new' : ''}`} title={title}>
    {state === 'done' && <Check animated={animated}/>}{state === 'record' && <Icon name="trophy"/>}{children}
  </span>;
}

export function ProgressBar({value, max = 100, label, warning = false}: {value: number; max?: number; label?: string; warning?: boolean}) {
  const fraction = Math.max(0, Math.min(1, value / Math.max(max, 1)));
  return <div className={'gym-progress' + (warning ? ' gym-progress--warning' : '')} role="progressbar" aria-label={label ?? 'Прогресс'} aria-valuemin={0} aria-valuemax={Math.max(1,max)} aria-valuenow={fraction * Math.max(1,max)}>
    <div className="gym-progress-enter"><div className="gym-progress-fill" style={{transform:`scaleX(${fraction})`}}/></div>
  </div>;
}

export function ProgressRing({value, label, children}: {value: number; label: string; children?: ReactNode}) {
  const length = 2 * Math.PI * 42;
  const progress = Math.max(0, Math.min(100,value));
  const segments = 24;
  return <div className="gym-ring" role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress}>
    <svg viewBox="0 0 100 100" aria-hidden="true"><circle cx="50" cy="50" r="42"/>
      {Array.from({length: Math.ceil(progress*segments/100)},(_,index) => <circle key={index} className="gym-ring-value" cx="50" cy="50" r="42"
        style={{animationDelay:index*10+'ms'}} strokeDasharray={`${length * Math.min(1/segments+.001,progress/100-index/segments)} ${length}`}
        transform={`rotate(${index*360/segments-90} 50 50)`}/>)}</svg>
    {children && <span>{children}</span>}
  </div>;
}

type Tab = {id: string; label: string};
export function Tabs({items, value, onChange, label}: {items: Tab[]; value: string; onChange: (id: string) => void; label: string}) {
  const active = Math.max(0, items.findIndex(item => item.id === value));
  return <nav className="gym-tabs" aria-label={label} style={{gridTemplateColumns:`repeat(${items.length}, minmax(0,1fr))`}}>
    <span className="gym-tab-indicator" style={{width:`${100/items.length}%`, transform:`translateX(${active * 100}%)`}} aria-hidden="true"/>
    {items.map(item => <Button key={item.id} tone="quiet" aria-pressed={item.id === value} onClick={() => onChange(item.id)}>{item.label}</Button>)}
  </nav>;
}

let activeTransition: ViewTransition|undefined;
export function changeView(update: () => void) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches || !document.startViewTransition) { update(); return; }
  activeTransition?.skipTransition();
  const transition = document.startViewTransition(() => flushSync(update));
  activeTransition = transition;
  void transition.finished.finally(() => { if (activeTransition === transition) activeTransition=undefined; }).catch(() => {});
}

export function Skeleton({label = 'Загрузка'}: {label?: string}) {
  return <div className="gym-skeleton" role="status" aria-label={label}/>;
}

export function Chart({values, label}: {values: number[]; label: string}) {
  const id = useId();
  if (!values.length) return <p className="gym-muted">Нет данных для графика</p>;
  const min = Math.min(...values);
  const range = Math.max(...values) - min;
  const points = values.map((value,index) => [values.length === 1 ? 136 : 10 + 252 * index / (values.length - 1), range ? 90 - 67 * (value-min)/range : 57]);
  const path = points.map(point => point.join(',')).join(' ');
  const [x,y] = points[points.length - 1];
  return <svg className="gym-chart" viewBox="0 0 272 104" role="img" aria-label={label}>
    <defs><linearGradient id={id} x2="0" y2="1"><stop stopColor="currentColor" stopOpacity=".2"/><stop offset="1" stopColor="currentColor" stopOpacity="0"/></linearGradient>
      <clipPath id={id + '-reveal'}><rect width="272" height="104" className="gym-chart-trace"/></clipPath></defs>
    <path d="M10 24h252M10 57h252M10 90h252" className="gym-chart-guides"/>
    <g clipPath={`url(#${id}-reveal)`}>
      {points.length > 1 && <>
        <polygon points={`10,100 ${path} ${x},100`} fill={`url(#${id})`}/>
        <polyline points={path}/>
      </>}
      <circle cx={x} cy={y} r="3.5"/>
    </g>
  </svg>;
}

export function UndoToast({message, onUndo, onDismiss, duration = 6000}: {message: string; onUndo: () => void; onDismiss: () => void; duration?: number}) {
  const dismiss = useRef(onDismiss);
  useLayoutEffect(() => { dismiss.current = onDismiss; },[onDismiss]);
  useEffect(() => { const timer = window.setTimeout(() => dismiss.current(),duration); return () => clearTimeout(timer); },[duration]);
  return <div className="gym-undo">
    <span role="status">{message}</span><Button tone="quiet" onClick={onUndo}>Отменить</Button>
    <div className="gym-undo-time" style={{animationDuration:`${duration}ms`}} aria-hidden="true"/>
  </div>;
}

export function Sheet({title, children, onClose}: {title: string; children: ReactNode; onClose: () => void}) {
  const titleId = useId();
  const layer = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLElement>(null);
  const backdrop = useRef<HTMLDivElement>(null);
  const start = useRef<number|null>(null);
  const offset = useRef(0);
  const close = useRef(onClose);
  useLayoutEffect(() => { close.current = onClose; },[onClose]);
  useEffect(() => {
    const previouslyFocused = document.activeElement;
    panel.current?.focus({preventScroll:true});
    return () => { if (previouslyFocused instanceof HTMLElement) previouslyFocused.focus({preventScroll:true}); };
  },[]);
  useEffect(() => {
    const viewport = window.visualViewport;
    if (!viewport) return;
    const update = () => {
      layer.current?.style.setProperty('--gym-keyboard-offset', Math.max(0,window.innerHeight-viewport.height-viewport.offsetTop)+'px');
      layer.current?.style.setProperty('--gym-visible-height', viewport.height + 'px');
    };
    update();
    viewport.addEventListener('resize',update);
    viewport.addEventListener('scroll',update);
    return () => { viewport.removeEventListener('resize',update); viewport.removeEventListener('scroll',update); };
  },[]);

  function move(event: PointerEvent) {
    if (start.current === null || !panel.current || !backdrop.current) return;
    offset.current = Math.max(0,event.clientY - start.current);
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    panel.current.style.transform = `translateY(${offset.current}px)`;
    backdrop.current.style.opacity = String(Math.max(0,1-offset.current/250));
  }

  function release(event: PointerEvent) {
    if (start.current === null || !panel.current || !backdrop.current) return;
    start.current = null;
    const distance = offset.current;
    offset.current = 0;
    panel.current.style.transform = '';
    backdrop.current.style.opacity = '';
    if (event.type !== 'pointercancel' && distance > 90) { close.current(); return; }
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    panel.current.animate([{transform:`translateY(${distance}px)`},{transform:'translateY(0)'}],{duration:220,easing:'cubic-bezier(.2,.85,.25,1.1)'});
  }

  return <div className="gym-sheet-layer" ref={layer}>
    <div className="gym-scrim" ref={backdrop} onClick={onClose} aria-hidden="true"/>
    <section className="gym-sheet" ref={panel} role="dialog" aria-modal="true" aria-labelledby={titleId} tabIndex={-1} onKeyDown={event => {
      if (event.key === 'Escape') { event.stopPropagation(); onClose(); }
      if (event.key !== 'Tab') return;
      const targets = Array.from(panel.current?.querySelectorAll<HTMLElement>('button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), a[href]') ?? []);
      const first = targets[0], last = targets.at(-1);
      if ((event.shiftKey && (document.activeElement === first || document.activeElement === panel.current)) || (!event.shiftKey && document.activeElement === last)) {
        event.preventDefault(); (event.shiftKey ? last : first)?.focus();
      }
    }}>
      <div className="gym-sheet-grip" aria-hidden="true" onPointerDown={event => {
        if (!event.isPrimary) return;
        start.current = event.clientY; event.currentTarget.setPointerCapture(event.pointerId);
      }} onPointerMove={move} onPointerUp={release} onPointerCancel={release}><span/></div>
      <header><h2 id={titleId}>{title}</h2><Button tone="quiet" icon="close" className="gym-icon-button" aria-label="Закрыть" onClick={onClose}/></header>
      <div className="gym-sheet-content">{children}</div>
    </section>
  </div>;
}
