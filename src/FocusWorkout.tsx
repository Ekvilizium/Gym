import { useEffect, useMemo, useRef, useState } from 'react';
import type { PointerEvent, ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { ask } from './diary-dialog.js';
import { modeOf, timed, targetSeconds, type Mode, type TimedResult } from './exerciseMode';
import TimedSet from './TimedSet';
import ExerciseSelect from './ExerciseSelect';
import ExerciseArt from './ExerciseArt';
import { shareCard } from './exports';
import Plates from './Plates';
import {
  advice,
  alternatives,
  diary,
  completed as priorSessions,
  identity,
  gym,
  baseGym,
  settings,
  stepFor,
  update,
  type Move,
  type Prescription,
} from './training';
import { assisted, volume } from './engine';
import {
  Button,
  Card,
  Check,
  Chip,
  ProgressBar,
  RollingValue,
  Sheet,
  Stepper,
  UndoToast,
} from './design/components';
import { Icon } from './design/icons';
import './design/workout.css';

type Row = {
  w: string | number;
  r: string | number;
  done: boolean;
  kind?: string;
  seconds?: number;
  distance?: number;
  resistance?: number;
};
type Exercise = Prescription & {
  sets: number;
  id: string;
  name: string;
  reps: string;
  rows: Row[];
  note?: string;
  superset?: string;
  mode?: Mode;
  seconds?: number;
};
type Step = { ei: number; ri: number };
type Panel = 'plates' | 'list' | 'technique' | 'history' | 'actions' | 'notes' | 'replacement';
type Props = {
  sessionKey: string;
  catalog: string[];
  ex: Exercise[];
  order: Step[];
  left: number;
  error: string;
  title: string;
  finished: boolean;
  elapsed?: number;
  previousVolume?: number;
  bestWeight: (exercise: string) => number;
  awake: boolean;
  setAwake: (value: boolean) => void;
  wakeStatus: string;
  previous: (name: string, index: number) => Row | undefined;
  replace: (index: number, name: string) => boolean;
  note: (index: number, value: string) => boolean;
  remove: (index: number) => Promise<boolean>;
  removal?: string;
  restoreRemoval: () => void;
  dismissRemoval: () => void;
  undo: (index: number, row: number) => boolean;
  add: (index: number) => boolean;
  close: () => void;
  adjust: (seconds: number) => void;
  finish: () => boolean;
  save: (index: number, row: number, weight: string, reps: string, result?: TimedResult) => boolean;
};

const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const formatTime = (seconds: number) => Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0');
const formatNumber = (value: number) => value.toLocaleString('ru-RU', { maximumFractionDigits: 1 });

function Count({ value }: { value: number }) {
  const [count, setCount] = useState(value);
  useEffect(() => {
    if (reducedMotion()) {
      setCount(value);
      return;
    }
    const start = performance.now();
    let frame = requestAnimationFrame(tick);
    function tick(now: number) {
      const progress = Math.min(1, (now - start) / 360);
      setCount(progress === 1 ? value : Math.round(value * (1 - (1 - progress) ** 3)));
      if (progress < 1) frame = requestAnimationFrame(tick);
    }
    return () => cancelAnimationFrame(frame);
  }, [value]);
  return (
    <>
      <span aria-hidden="true">{formatNumber(count)}</span>
      <span className="gym-visually-hidden">{formatNumber(value)}</span>
    </>
  );
}

function RecordBurst() {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const element = canvas.current;
    const context = element?.getContext('2d');
    if (!element || !context || reducedMotion()) return;
    const color = getComputedStyle(element).getPropertyValue('--gym-accent');
    const pieces = Array.from({ length: 32 }, (_, index) => ({
      angle: index * 2.4,
      speed: 0.45 + (index % 5) * 0.16,
      size: 1.5 + (index % 3),
    }));
    const start = performance.now();
    let frame = requestAnimationFrame(tick);
    function tick(now: number) {
      if (!context) return;
      const progress = Math.min(1, (now - start) / 1000);
      context.clearRect(0, 0, 360, 240);
      context.fillStyle = color;
      context.globalAlpha = 1 - progress;
      for (const piece of pieces) {
        const distance = progress * 170 * piece.speed;
        context.fillRect(
          180 + Math.cos(piece.angle) * distance,
          96 + Math.sin(piece.angle) * distance + 80 * progress ** 2,
          piece.size,
          piece.size,
        );
      }
      if (progress < 1) frame = requestAnimationFrame(tick);
    }
    return () => cancelAnimationFrame(frame);
  }, []);
  return <canvas className="gym-record-burst" ref={canvas} width="360" height="240" aria-hidden="true" />;
}

function WorkoutSummary({ p, done }: { p: Props; done: number }) {
  const moved = Math.round(volume({ ex: p.ex, date: '', finished: p.finished }));
  const difference = p.previousVolume === undefined ? undefined : moved - Math.round(p.previousVolume);
  const records = p.ex.flatMap((ex) => {
    if (assisted(ex.name)) return [];
    const previous = p.bestWeight(ex.name);
    const weight = Math.max(
      0,
      ...ex.rows.filter((row) => row.done && (!row.kind || row.kind === 'work')).map((row) => Number(row.w) || 0),
    );
    return previous > 0 && weight > previous ? [{ id: ex.id, name: ex.name, weight }] : [];
  });
  const metrics: { label: string; value: ReactNode; unit?: string }[] = [
    { label: 'Подходы', value: <Count value={done} /> },
    { label: 'Тоннаж', value: <Count value={moved} />, unit: 'кг' },
    { label: 'Время', value: p.elapsed === undefined ? '—' : formatTime(p.elapsed) },
  ];
  return (
    <div className="gym-summary">
      <h1>{p.finished ? 'Тренировка завершена' : 'Итог тренировки'}</h1>
      <p className="gym-muted">{p.title}</p>
      {p.finished && records.length > 0 && <RecordBurst />}
      <div className="gym-summary-metrics">
        {metrics.map((metric, index) => (
          <Card key={metric.label} style={{ animationDelay: index * 60 + 'ms' }}>
            <span>{metric.label}</span>
            <b>
              {metric.value}
              {metric.unit && <small> {metric.unit}</small>}
            </b>
          </Card>
        ))}
      </div>
      {p.finished && (
        <Button onClick={() => shareCard(diary().sessions[p.sessionKey])}>Сохранить итог в PNG</Button>
      )}
      {difference !== undefined && (
        <p>
          {difference > 0 ? '+' : ''}
          {formatNumber(difference)} кг к прошлой тренировке
        </p>
      )}
      {records.length > 0 && (
        <div className="gym-records">
          {records.map((record) => (
            <div key={record.id}>
              <Chip state="record" animated={p.finished}>
                Рекорд
              </Chip>
              <span>
                {record.name} · {formatNumber(record.weight)} кг
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export default function FocusWorkout(p: Props) {
  const storageKey = 'gym-focus-step:' + sessionStorage.getItem('gym-workout-owner') + ':' + p.sessionKey;
  const [selected, setSelected] = useState<number | null>(null);
  const [summary, setSummary] = useState<number | null>(() => {
    const raw = localStorage.getItem(storageKey);
    return raw !== null && Number.isInteger(Number(raw)) ? Number(raw) : null;
  });
  const [panel, setPanel] = useState<Panel | null>(null);
  const state = useMemo(() => diary(), [p.ex]);
  const cfg = state.training || {},
    club = gym(cfg);
  const past = useMemo(
    () => priorSessions(state).filter((x) => x.date < p.sessionKey.slice(0, 10)),
    [state, p.sessionKey],
  );
  const [deferred, setDeferred] = useState<number[]>([]);
  const [lastSaved, setLastSaved] = useState<Step | null>(null);
  const [signal, setSignal] = useState(!!cfg.signal);
  const [restDone, setRestDone] = useState(false);
  const [direction, setDirection] = useState(0);
  const [note, setNote] = useState('');
  const audio = useRef<AudioContext | null>(null);
  const peak = useRef(0);
  const wasRest = useRef(false);
  const card = useRef<HTMLDivElement>(null);
  const viewport = useRef<HTMLDivElement>(null);
  const slide = useRef<HTMLElement | null>(null);
  const gesture = useRef<{ x: number; y: number; delta: number } | null>(null);
  const heading = useRef<HTMLButtonElement>(null);

  const pending = p.order.filter((item) => !p.ex[item.ei].rows[item.ri].done);
  const step =
    pending.find((item) => item.ei === selected) ||
    pending.find((item) => !deferred.includes(item.ei)) ||
    pending[0];
  const exercise = step ? p.ex[step.ei] : undefined;
  const row = step ? exercise?.rows[step.ri] : undefined;
  const weightStep = exercise ? stepFor(exercise.name, cfg, exercise) : 2.5;
  const previous = step && exercise ? p.previous(exercise.name, step.ri) : undefined;
  const key = identity(exercise?.name || '');
  const lastExercise = exercise && past.flatMap((s) => s.ex).find((x) => identity(x.name) === key);
  const hint = lastExercise && exercise ? advice({ ...lastExercise, reps: exercise.reps }, cfg, exercise) : null;
  const last =
    step && exercise
      ? exercise.rows
          .slice(0, step.ri)
          .reverse()
          .find((item) => item.done)
      : undefined;
  const [weight, setWeight] = useState('');
  const [reps, setReps] = useState('');
  const completed = summary === null ? undefined : p.ex[summary];
  const done = p.ex.flatMap((item) => item.rows).filter((item) => item.done).length;
  const total = p.ex.reduce((count, item) => count + item.rows.length, 0);
  const exerciseIndexes = [...new Set(pending.map((item) => item.ei))];
  const exercisePosition = step ? exerciseIndexes.indexOf(step.ei) : -1;
  const nextIndex = exerciseIndexes[exercisePosition + 1];
  const previousIndex = exerciseIndexes[exercisePosition - 1];
  const resting = p.left > 0 && !p.finished;
  const timedExercise = exercise ? timed(exercise) : false;

  useEffect(() => {
    const oldOverflow = document.body.style.overflow;
    const app = document.getElementById('root');
    const oldInert = app?.inert;
    document.body.style.overflow = 'hidden';
    if (app) app.inert = true;
    heading.current?.focus({ preventScroll: true });
    return () => {
      document.body.style.overflow = oldOverflow;
      if (app) app.inert = oldInert ?? false;
      void audio.current?.close();
      slide.current?.remove();
    };
  }, []);

  useEffect(() => {
    if (p.left > 0) {
      peak.current = Math.max(peak.current, p.left);
      wasRest.current = true;
    } else if (wasRest.current) {
      wasRest.current = false;
      peak.current = 0;
      setRestDone(true);
      if (signal && document.visibilityState === 'visible') {
        try {
          const context = audio.current;
          if (context?.state === 'running') {
            const oscillator = context.createOscillator(),
              gain = context.createGain();
            oscillator.connect(gain);
            gain.connect(context.destination);
            gain.gain.value = 0.12;
            oscillator.frequency.value = 660;
            oscillator.start();
            oscillator.stop(context.currentTime + 0.25);
          }
          navigator.vibrate?.(200);
        } catch {
          /* Audio and vibration are optional on this device. */
        }
      }
    }
  }, [p.left, signal]);

  useEffect(() => {
    if (!restDone) return;
    const timer = window.setTimeout(() => setRestDone(false), 360);
    return () => clearTimeout(timer);
  }, [restDone]);

  useEffect(() => {
    setWeight(
      String(
        row?.w !== '' && row?.w != null
          ? row.w
          : previous && (previous.kind || 'work') === (row?.kind || 'work')
            ? previous.w
            : row?.kind === 'warmup'
              ? ''
              : (last?.w ?? exercise?.target ?? ''),
      ),
    );
    setReps(
      String(
        row?.r !== '' && row?.r != null
          ? row.r
          : previous && (previous.kind || 'work') === (row?.kind || 'work')
            ? previous.r
            : row?.kind === 'warmup'
              ? ''
              : (last?.r ?? ''),
      ),
    );
  }, [step?.ei, step?.ri, row?.w, row?.r, exercise?.name]);

  useEffect(() => {
    if (summary === null) localStorage.removeItem(storageKey);
    else localStorage.setItem(storageKey, String(summary));
  }, [summary, storageKey]);

  function submit(result?: TimedResult) {
    if (!step || !exercise) return false;
    if (signal)
      try {
        audio.current ??= new AudioContext();
        void audio.current.resume();
      } catch {}
    const partner = exercise.superset
      ? p.ex.findIndex((item, index) => index !== step.ei && item.superset === exercise.superset)
      : -1;
    const group = partner >= 0 ? [step.ei, partner] : [step.ei];
    const complete = group.every((index) =>
      p.ex[index].rows.every((item, rowIndex) => item.done || (index === step.ei && rowIndex === step.ri)),
    );
    if (
      !p.save(
        step.ei,
        step.ri,
        result ? '0' : modeOf(exercise) === 'body' ? weight || '0' : weight,
        result ? '0' : reps,
        result,
      )
    )
      return false;
    setLastSaved(step);
    setSelected(null);
    if (complete) setSummary(step.ei);
    return true;
  }

  function undoLast() {
    if (!lastSaved || !p.undo(lastSaved.ei, lastSaved.ri)) return;
    setSelected(lastSaved.ei);
    setSummary(null);
    setLastSaved(null);
    setPanel(null);
    p.adjust(0);
  }

  function choose(index: number) {
    setSelected(index);
    setSummary(null);
    setPanel(null);
    p.adjust(0);
  }

  function animateOutgoing(copy: HTMLElement | null, frames: Keyframe[], duration: number, easing: string) {
    const parent = viewport.current;
    slide.current?.remove();
    if (!copy || !parent || reducedMotion()) return;
    copy.inert = true;
    copy.setAttribute('aria-hidden', 'true');
    copy.classList.add('gym-exercise-ghost');
    copy.style.transform = '';
    copy.querySelectorAll('[id]').forEach((element) => element.removeAttribute('id'));
    parent.append(copy);
    slide.current = copy;
    const animation = copy.animate(frames, { duration, easing });
    void animation.finished.then(
      () => copy.remove(),
      () => copy.remove(),
    );
  }

  function switchExercise(index: number, sign: number, delta = 0) {
    const copy = card.current?.cloneNode(true) as HTMLElement | undefined;
    animateOutgoing(
      copy ?? null,
      [
        { transform: 'translateX(' + delta + 'px)', opacity: 1 },
        { transform: 'translateX(' + -sign * (viewport.current?.clientWidth ?? 0) + 'px)', opacity: 0 },
      ],
      220,
      'cubic-bezier(.4,0,1,1)',
    );
    setDirection(sign);
    choose(index);
  }

  function startGesture(event: PointerEvent<HTMLDivElement>) {
    if (!event.isPrimary || (event.target as Element).closest('button, input, label, a, textarea, select')) return;
    gesture.current = { x: event.clientX, y: event.clientY, delta: 0 };
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function moveGesture(event: PointerEvent<HTMLDivElement>) {
    const drag = gesture.current;
    if (!drag || !card.current) return;
    const delta = event.clientX - drag.x;
    if (!drag.delta && Math.abs(delta) < Math.abs(event.clientY - drag.y)) return;
    drag.delta = delta;
    if (reducedMotion()) return;
    card.current.style.transform =
      'translateX(' +
      ((delta < 0 && nextIndex === undefined) || (delta > 0 && previousIndex === undefined)
        ? delta * 0.22
        : delta) +
      'px)';
  }

  function endGesture(event: PointerEvent<HTMLDivElement>) {
    const drag = gesture.current;
    gesture.current = null;
    if (!drag || !card.current) return;
    const element = card.current;
    const transform = element.style.transform;
    element.style.transform = '';
    const index = drag.delta < 0 ? nextIndex : previousIndex;
    if (event.type !== 'pointercancel' && Math.abs(drag.delta) >= 55 && index !== undefined) {
      switchExercise(index, drag.delta < 0 ? 1 : -1, drag.delta);
    } else if (transform && !reducedMotion()) {
      element.animate([{ transform }, { transform: 'translateX(0)' }], {
        duration: 220,
        easing: 'cubic-bezier(.2,.85,.25,1.1)',
      });
    }
  }

  function defer() {
    if (!step || !exercise) return;
    setDeferred((items) => [
      ...items,
      step.ei,
      ...(exercise.superset
        ? p.ex.flatMap((item, index) => (item.superset === exercise.superset ? [index] : []))
        : []),
    ]);
    setSelected(null);
    setPanel(null);
  }

  const panelTitles: Record<Panel, string> = {
    plates: 'Блины',
    list: 'Упражнения',
    technique: 'Техника',
    history: 'Прошлая тренировка',
    actions: 'Действия с упражнением',
    notes: 'Заметка',
    replacement: 'Заменить упражнение',
  };
  let panelContent: ReactNode;
  if (panel === 'list') {
    panelContent = (
      <>
        {p.ex.map((item, index) => (
          <Button className="gym-step-list" key={item.id} onClick={() => choose(index)}>
            <span>{item.name}</span>
            <small>
              {item.rows.filter((set) => set.done).length}/{item.rows.length}
            </small>
          </Button>
        ))}
        <label className="gym-workout-toggle">
          <input type="checkbox" checked={p.awake} onChange={(event) => p.setAwake(event.target.checked)} /> Не
          выключать экран
        </label>
        {p.wakeStatus && <small>{p.wakeStatus}</small>}
        <label className="gym-workout-toggle">
          <input
            type="checkbox"
            checked={signal}
            onChange={(event) => {
              const enabled = event.target.checked;
              setSignal(enabled);
              void update((t) => {
                t.signal = enabled;
              });
              if (event.target.checked)
                try {
                  audio.current ??= new AudioContext();
                  void audio.current.resume();
                } catch {
                  /* Audio is optional. */
                }
            }}
          />{' '}
          Сигнал отдыха
        </label>
        <small>На заблокированном экране звук может не сработать. При возврате время пересчитается.</small>
        <label>
          Шаг веса
          <select
            value={weightStep}
            onChange={(event) => {
              const n = Number(event.target.value);
              void update((t) => {
                (t.steps ??= {})[key] = n;
              });
            }}
          >
            {[0.5, 1, 2, 2.5, 5].map((value) => (
              <option key={value} value={value}>
                {formatNumber(value)} кг
              </option>
            ))}
          </select>
        </label>
        <Button tone="quiet" onClick={p.close}>
          Редактировать тренировку
        </Button>
      </>
    );
  } else if (panel && exercise && step) {
    if (panel === 'technique') panelContent = <ExerciseArt name={exercise.name} />;
    if (panel === 'history')
      panelContent = exercise.rows.map((_, index) => {
        const old = p.previous(exercise.name, index);
        return (
          <div className="gym-history-row" key={index}>
            <span>Подход {index + 1}</span>
            <b>{old ? (old.seconds === undefined ? old.w + ' кг × ' + old.r : old.seconds + ' сек.') : '—'}</b>
          </div>
        );
      });
    if (panel === 'notes')
      panelContent = (
        <>
          <label>
            Заметка к упражнению
            <textarea value={note} onChange={(event) => setNote(event.target.value)} rows={4} />
          </label>
          <Button
            tone="primary"
            onClick={() => {
              if (p.note(step.ei, note)) setPanel(null);
            }}
          >
            Сохранить заметку
          </Button>
        </>
      );
    if (panel === 'replacement')
      panelContent = (
        <ExerciseSelect
          names={p.catalog.filter((name) => name !== exercise.name)}
          value={exercise.name}
          onChange={async (name) => {
            if (
              exercise.rows.some((item) => item.done) &&
              !(await ask('Сохранить выполненные подходы отдельно и заменить оставшиеся?'))
            )
              return;
            if (p.replace(step.ei, name)) {
              setSelected(null);
              setDeferred([]);
              setPanel(null);
              setSummary(null);
              setLastSaved(null);
            }
          }}
        />
      );
    if (panel === 'plates') panelContent = <Plates initial={Number(weight)} onClose={() => setPanel(null)} />;
    if (panel === 'actions')
      panelContent = (
        <>
          <Button onClick={() => setPanel('plates')}>Калькулятор блинов</Button>
          <details className="suite">
            <summary>Тренажёр занят</summary>
            <Button onClick={defer}>Вернуться позже</Button>
            {alternatives(exercise, p.catalog, cfg, past).map(({ n }) => (
              <Button
                key={n}
                onClick={async () => {
                  if (
                    (await ask('Заменить на «' + n + '»? Выполненные подходы сохранятся.', 'Заменить')) &&
                    p.replace(step.ei, n)
                  ) {
                    setSelected(null);
                    setLastSaved(null);
                    setDeferred([]);
                    setPanel(null);
                  }
                }}
              >
                {n}
              </Button>
            ))}
          </details>
          <label>
            Настройки тренажёра · {club.name}
            <input
              key={key}
              defaultValue={club.machines[key] || ''}
              placeholder="Сиденье, спинка, рукоятка"
              onBlur={(event) => {
                const value = event.target.value;
                if (value !== (club.machines[key] || ''))
                  void update((t) => {
                    (t.gyms ??= [baseGym()])[t.gym || 0].machines[key] = value;
                  });
              }}
            />
          </label>
          <Button icon="swap" onClick={() => setPanel('replacement')}>
            Заменить упражнение
          </Button>
          <Button
            icon="notes"
            onClick={() => {
              setNote(exercise.note ?? '');
              setPanel('notes');
            }}
          >
            Написать заметку
          </Button>
          <Button
            icon="plus"
            onClick={() => {
              if (p.add(step.ei)) setPanel(null);
            }}
          >
            Добавить подход
          </Button>
          <Button
            disabled={
              !pending.some(
                (item) =>
                  item.ei !== step.ei && (!exercise.superset || p.ex[item.ei].superset !== exercise.superset),
              )
            }
            onClick={defer}
          >
            Отложить упражнение
          </Button>
          {lastSaved && <Button onClick={undoLast}>Отменить последний подход</Button>}
          <Button tone="quiet" onClick={p.close}>
            Редактировать упражнение и отдых
          </Button>
          <Button
            className="gym-destructive"
            tone="quiet"
            disabled={p.ex.length <= 1}
            onClick={async () => {
              const copy = card.current?.cloneNode(true) as HTMLElement | undefined;
              if (await p.remove(step.ei)) {
                setSelected(null);
                setDeferred([]);
                setLastSaved(null);
                setPanel(null);
                animateOutgoing(
                  copy ?? null,
                  [
                    { transform: 'scaleY(1)', opacity: 1 },
                    { transform: 'scaleY(0)', opacity: 0 },
                  ],
                  220,
                  'cubic-bezier(.4,0,1,1)',
                );
              }
            }}
          >
            Убрать упражнение
          </Button>
        </>
      );
  }

  const headline = p.title;
  return createPortal(
    <div
      className="gym-workout"
      role="dialog"
      aria-modal="true"
      aria-label="Пошаговая тренировка"
      onKeyDown={(event) => {
        if (!panel && event.key === 'Escape') p.close();
      }}
    >
      <div className="gym-workout-layout" inert={panel !== null}>
        <header className="gym-workout-header">
          <Button
            ref={heading}
            icon="close"
            className="gym-icon-button"
            aria-label="Выйти в список"
            onClick={p.close}
          />
          <div>
            <strong>Тренировка</strong>
            <span aria-label={done + ' из ' + total + ' подходов'}>
              <RollingValue value={done} /> / {total} подходов
            </span>
          </div>
          {p.finished ? (
            <div />
          ) : (
            <Button
              icon="list"
              className="gym-icon-button"
              aria-label="Список упражнений"
              onClick={() => setPanel('list')}
            />
          )}
        </header>
        <ProgressBar value={done} max={total} label="Выполнено подходов" />
        <main className="gym-workout-main">
          {p.finished || (!step && !completed && !resting) ? (
            <WorkoutSummary p={p} done={done} />
          ) : resting ? (
            <div className="gym-rest gym-view-in">
              <div className="gym-rest-mark">
                <Icon name="timer" />
              </div>
              <h1>Время отдыха</h1>
              <div className="gym-rest-clock" aria-label={'Осталось ' + p.left + ' секунд'}>
                <RollingValue value={formatTime(p.left)} direction={-1} />
              </div>
              <div className="gym-rest-controls">
                <Button icon="minus" onClick={() => p.adjust(-15)}>
                  15 сек.
                </Button>
                <Button icon="plus" onClick={() => p.adjust(30)}>
                  30 сек.
                </Button>
              </div>
              {lastSaved && (
                <div className="gym-rest-receipt">
                  <Chip state="done" animated>
                    {lastSaved.ri + 1}
                  </Chip>
                  <span>Подход записан</span>
                </div>
              )}
              {exercise && (
                <Card className="gym-rest-next">
                  <span>Далее</span>
                  <strong>{exercise.name}</strong>
                </Card>
              )}
            </div>
          ) : completed ? (
            <div className="gym-workout-complete gym-view-in">
              <div className="gym-rest-mark gym-complete-mark">
                <Check animated />
              </div>
              <h1>Упражнение выполнено</h1>
              <p>{completed.name}</p>
              <div className="gym-set-chips">
                {completed.rows.map((item, index) => (
                  <Chip
                    key={index}
                    state={item.done ? 'done' : 'pending'}
                    animated={item.done && lastSaved?.ri === index}
                  >
                    {index + 1}
                  </Chip>
                ))}
              </div>
              <Button
                onClick={() => {
                  if (summary !== null && p.add(summary)) {
                    setSelected(summary);
                    setSummary(null);
                  }
                }}
              >
                Добавить ещё подход
              </Button>
            </div>
          ) : (
            step &&
            exercise && (
              <div className="gym-exercise-viewport" ref={viewport}>
                <div
                  className="gym-exercise-slide"
                  key={exercise.id}
                  ref={card}
                  data-direction={direction}
                  onPointerDown={startGesture}
                  onPointerMove={moveGesture}
                  onPointerUp={endGesture}
                  onPointerCancel={endGesture}
                >
                  <div className="gym-exercise-context">
                    <span>{headline}</span>
                    <span>
                      {step.ei + 1} из {p.ex.length}
                    </span>
                  </div>
                  <div className="gym-exercise-heading">
                    <h1>{exercise.name}</h1>
                    <div className="gym-exercise-paging">
                      <Button
                        icon="back"
                        tone="quiet"
                        aria-label="Предыдущее упражнение"
                        className="gym-icon-button"
                        disabled={previousIndex === undefined}
                        onClick={() => switchExercise(previousIndex, -1)}
                      />
                      <Button
                        icon="next"
                        tone="quiet"
                        aria-label="Следующее упражнение"
                        className="gym-icon-button"
                        disabled={nextIndex === undefined}
                        onClick={() => switchExercise(nextIndex, 1)}
                      />
                    </div>
                  </div>
                  <div className="gym-workout-tools">
                    <Button icon="eye" onClick={() => setPanel('technique')}>
                      Техника
                    </Button>
                    <Button icon="history" onClick={() => setPanel('history')}>
                      История
                    </Button>
                    <Button
                      icon="more"
                      className="gym-icon-button"
                      aria-label="Действия с упражнением"
                      onClick={() => setPanel('actions')}
                    />
                  </div>
                  <div className="gym-current-set">
                    <div className="gym-set-heading">
                      <h2>
                        Подход {step.ri + 1} из {exercise.rows.length}
                      </h2>
                      <span>
                        {exercise.superset ? 'Суперсет' : timedExercise ? 'На время' : exercise.reps + ' повт.'}
                      </span>
                    </div>
                    <div className="gym-set-chips" aria-label="Состояние подходов">
                      {exercise.rows.map((item, index) => (
                        <Chip
                          key={index}
                          title={'Подход ' + (index + 1)}
                          state={item.done ? 'done' : index === step.ri ? 'current' : 'pending'}
                          animated={item.done && lastSaved?.ei === step.ei && lastSaved.ri === index}
                        >
                          {index + 1}
                        </Chip>
                      ))}
                    </div>
                    {timedExercise ? (
                      <TimedSet
                        key={step.ei + ':' + step.ri + ':' + exercise.name}
                        id={p.sessionKey + ':' + step.ei + ':' + step.ri + ':' + exercise.name}
                        target={targetSeconds(exercise)}
                        cardio={modeOf(exercise) === 'cardio'}
                        save={submit}
                      />
                    ) : (
                      <div className="gym-stepper-grid">
                        <Stepper
                          label={assisted(exercise.name) ? 'Противовес' : modeOf(exercise) === 'body' ? 'Доп. вес' : 'Вес'}
                          unit="кг"
                          value={weight}
                          onChange={setWeight}
                          step={weightStep}
                          min={0}
                        />
                        <Stepper label="Повторения" value={reps} onChange={setReps} step={1} min={1} />
                      </div>
                    )}
                    {!timedExercise && (
                      <small className="hint">
                        {[
                          row?.kind === 'warmup' ? 'Разминка' : '',
                          club.machines[key],
                          exercise.target ? 'Цель ' + exercise.target + ' кг' : '',
                          hint && row?.kind !== 'warmup'
                            ? (hint.increase ? 'Попробуй ' : 'Сохрани ') + hint.weight + ' кг'
                            : '',
                          p.bestWeight(exercise.name) ? 'Рекорд ' + p.bestWeight(exercise.name) + ' кг' : '',
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </small>
                    )}
                    {previous && !timedExercise && (
                      <div className="gym-workout-previous">
                        <span>
                          Прошлый раз{' '}
                          <b>
                            {previous.w} кг × {previous.r}
                          </b>
                        </span>
                        <Button
                          tone="quiet"
                          onClick={() => {
                            setWeight(String(previous.w));
                            setReps(String(previous.r));
                          }}
                        >
                          Повторить
                        </Button>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )
          )}
        </main>
        <footer className="gym-workout-footer">
          {p.removal && (
            <UndoToast
              key={p.removal}
              message={'Удалено: ' + p.removal}
              onUndo={p.restoreRemoval}
              onDismiss={p.dismissRemoval}
            />
          )}
          {lastSaved && (resting || completed) && (
            <Button className="gym-undo-set" tone="quiet" onClick={undoLast}>
              Отменить последний подход
            </Button>
          )}
          {p.error && <p role="alert">{p.error}</p>}
          {(!timedExercise || resting || completed || p.finished || !step) && (
            <Button
              tone="primary"
              className={
                'gym-workout-cta' +
                (resting ? ' gym-workout-cta--rest' : '') +
                (restDone ? ' gym-workout-cta--flash' : '')
              }
              onClick={() => {
                if (p.finished) p.close();
                else if (resting) p.adjust(0);
                else if (completed) setSummary(null);
                else if (!step) p.finish();
                else submit();
              }}
            >
              {resting ? (
                <>
                  <span
                    className={'gym-rest-fill' + (p.left <= 5 ? ' gym-rest-fill--last' : '')}
                    style={{ transform: 'scaleX(' + p.left / Math.max(peak.current, p.left, 1) + ')' }}
                    aria-hidden="true"
                  />
                  <span className="gym-rest-button-label">
                    <Icon name="timer" /> Пропустить отдых
                  </span>
                </>
              ) : (
                <>
                  <Icon name={completed || p.finished ? 'next' : 'check'} />
                  {p.finished
                    ? 'К тренировке'
                    : completed
                      ? exercise
                        ? 'Следующее упражнение'
                        : 'К итогам тренировки'
                      : !step
                        ? 'Завершить тренировку'
                        : 'Записать подход'}
                </>
              )}
            </Button>
          )}
        </footer>
      </div>
      {panel && (
        <Sheet title={panelTitles[panel]} onClose={() => setPanel(null)}>
          {panelContent}
        </Sheet>
      )}
    </div>,
    document.body,
  );
}
