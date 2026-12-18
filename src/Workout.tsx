import {
  prepare,
  phase,
  gym,
  settings,
  replaceMove,
  identity,
  stepFor,
  advice as recommend,
  type Session as Saved,
  type Move,
} from './training';
import { useRest } from './rest';
import { Button, Check, ProgressBar, Sheet, UndoToast } from './design/components';
import { Icon } from './design/icons';
import { ScreenHeading } from './design/screens';
import { readDiaryRaw, writeDiary } from './diary-store.js';
import { modeOf, timed, defaults, type Mode } from './exerciseMode';
import FocusWorkout from './FocusWorkout';
import ExerciseSelect, { Eye } from './ExerciseSelect';
import { removeDraft, confirmDraftRemoval } from './drafts';
import ExerciseHistory from './ExerciseHistory';
import Calendar from './Calendar';
import {personalNames} from './exerciseDatabase'
import { extras, classify } from './exerciseCatalog';
import ExerciseArt from './ExerciseArt';
import { useState, useEffect, useMemo } from 'react';
import { ask } from './diary-dialog.js';
import { readWorkoutContext, saveWorkoutContext, today } from './workout-context';
import { assisted, suggest, volume } from './engine';
type Row = {
  w: string | number;
  r: string | number;
  done: boolean;
  seconds?: number;
  distance?: number;
  resistance?: number;
  kind?: string;
  rir?: string;
};
type Ex = {
  id: string;
  name: string;
  sets: number;
  reps: string;
  mode?: Mode;
  seconds?: number;
  rows?: Row[];
  note?: string;
  rest?: number;
  superset?: string;
};
type Day = { id: string; name: string; ex: Ex[] };
type Plan = { id: string; name: string; days: Day[] };
type Session = {
  date: string;
  plan: string;
  day: string;
  name: string;
  ex: (Ex & { rows: Row[] })[];
  finished: boolean;
  startedAt?: number;
  endedAt?: number;
};
type Data = {
  version: number;
  active: string;
  plans: Plan[];
  sessions: Record<string, Session>;
  rest: number;
  [k: string]: unknown;
};
const blank = (): Row => ({ w: '', r: '', done: false });
function read(raw = readDiaryRaw()): Data {
  const s = JSON.parse(raw || 'null');
  if (!s || s.version !== 3 || !Array.isArray(s.plans) || !s.sessions) throw Error('Invalid storage');
  return s;
}
const scrollMotion = () => (matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth');
export default function Workout({ owner }: { owner: string }) {
  const [summaryKey, setSummaryKey] = useState(''),
    [focus, setFocus] = useState(() => localStorage.getItem('gym-focus-open') === '1');
  function toggleFocus(v: boolean) {
    localStorage.setItem('gym-focus-open', v ? '1' : '0');
    setFocus(v);
    if (!v) setSummaryKey('');
  }
  const [tech, setTech] = useState('');
  const [expandedCards, setExpandedCards] = useState<Record<string, boolean>>({});
  const [context, setContext] = useState(readWorkoutContext),
    { date, day } = context;
  function setDate(value: string) {
    setContext((current) => ({ ...current, date: value, explicit: true }));
  }
  function setDay(value: string) {
    setContext((current) => ({ ...current, day: value }));
  }
  const [historyName, setHistoryName] = useState(''),
    [calendarOpen, setCalendarOpen] = useState(false),
    [rev, setRev] = useState(0),
    [error, setError] = useState(''),
    [undo, setUndo] = useState<{ key: string; index: number; exercise: Ex & { rows: Row[] } } | null>(null),
    [picker, setPicker] = useState<{ index: number; name: string; sets: number; reps: string } | null>(null);
  useEffect(() => {
    saveWorkoutContext(context);
  }, [context]);
  useEffect(() => {
    function refresh() {
      if (document.visibilityState !== 'visible') return;
      const current = today();
      setContext((value) =>
        !value.explicit && value.date !== current ? { date: current, day: '', explicit: false } : value,
      );
    }
    document.addEventListener('visibilitychange', refresh);
    window.addEventListener('pageshow', refresh);
    const timer = setInterval(refresh, 30000);
    refresh();
    return () => {
      document.removeEventListener('visibilitychange', refresh);
      window.removeEventListener('pageshow', refresh);
      clearInterval(timer);
    };
  }, []);
  const [awake, setAwake] = useState(false),
    [wakeStatus, setWakeStatus] = useState('');
  useEffect(() => {
    if (!awake) return;
    let lock: WakeLockSentinel | undefined,
      closed = false;
    const acquire = async () => {
      if (document.visibilityState !== 'visible' || closed || (lock && !lock.released)) return;
      try {
        if (!navigator.wakeLock) throw Error();
        const next = await navigator.wakeLock.request('screen');
        if (closed) {
          await next.release();
          return;
        }
        lock = next;
        setWakeStatus('Экран не гаснет');
        next.addEventListener('release', () => {
          if (!closed) setWakeStatus('Удержание экрана приостановлено');
        });
      } catch {
        if (!closed) setWakeStatus('Удержание экрана недоступно');
      }
    };
    void acquire();
    document.addEventListener('visibilitychange', acquire);
    return () => {
      closed = true;
      document.removeEventListener('visibilitychange', acquire);
      void lock?.release();
    };
  }, [awake]);
  const snapshot = readDiaryRaw();
  const s = useMemo(() => {
    try {
      return read(snapshot);
    } catch {
      return null;
    }
  }, [rev, snapshot]);
  const saved = s?.sessions[[date, context.plan ?? s.active, day].join('|')];
  const p =
    s?.plans.find((p) => p.id === (context.plan ?? s.active)) ||
    (saved ? { id: saved.plan, name: saved.name, days: [] as Day[] } : s?.plans[0]);
  const d =
    p?.days.find((d) => d.id === day) || (saved ? { id: day, name: saved.name, ex: saved.ex } : p?.days[0]);
  const cfg = (s?.training as import('./training').Training) || {};
  const { left, setEnd } = useRest(owner, [date, p?.id, d?.id].join('|'));
  if (!s || !p) return <p>Не удалось загрузить дневник.</p>;
  if (!d) return <p>Нет тренировочных дней.</p>;
  const key = date + '|' + p.id + '|' + d.id;
  const fresh = (): Session => ({
    date,
    plan: p.id,
    day: d.id,
    name: d.name,
    ...{ gym: gym(cfg).name, phase: phase(cfg, date) },
    ex: prepare(d.ex, phase(cfg, date)) as Session['ex'],
    finished: false,
  });
  const session = s.sessions[key] || fresh();
  const catalog = [
    ...new Set([
      ...extras.map((x) => x[0]),...personalNames(),
      ...s.plans.flatMap((p) => p.days.flatMap((d) => d.ex.map((e) => e.name))),
    ]),
  ].sort((a, b) => a.localeCompare(b, 'ru'));
  function change(fn: (x: Session) => void) {
    try {
      if (date > today()) {
        setError('Для будущей даты используй планирование в календаре.');
        return false;
      }
      if (!context.explicit && date !== today()) {
        setContext({ date: today(), day: '', explicit: false });
        setError('Дата тренировки обновилась. Повтори действие.');
        return false;
      }
      const latest = read(snapshot);
      const x = latest.sessions[key] ?? fresh();
      fn(x);
      latest.sessions[key] = x;
      writeDiary(latest, snapshot);
      setRev((n) => n + 1);
      setError('');
      return true;
    } catch {
      setError('Не удалось сохранить тренировку');
      return false;
    }
  }
  const pair = (i: number) => {
    const e = session.ex[i];
    return e.superset ? session.ex.findIndex((v, k) => k !== i && v.superset === e.superset) : -1;
  };
  const order: { ei: number; ri: number }[] = [];
  session.ex.forEach((e, i) => {
    const p = pair(i);
    if (p >= 0 && p < i) return;
    for (let j = 0; j < Math.max(e.rows.length, p >= 0 ? session.ex[p].rows.length : 0); j++) {
      if (e.rows[j]) order.push({ ei: i, ri: j });
      if (p >= 0 && session.ex[p].rows[j]) order.push({ ei: p, ri: j });
    }
  });
  const pending = order.find((v) => !session.ex[v.ei].rows[v.ri].done);
  const nextEx = pending?.ei ?? -1,
    nextRow = pending?.ri ?? -1;
  function complete(i: number, j: number) {
    const e = session.ex[i],
      r = e.rows[j];
    if (!r.done && timed(e)) {
      setError('Для упражнения на время используй пошаговый режим');
      toggleFocus(true);
      return;
    }
    if (
      !r.done &&
      (r.w === '' ||
        r.r === '' ||
        !Number.isFinite(Number(r.w)) ||
        Number(r.w) < 0 ||
        !Number.isInteger(Number(r.r)) ||
        Number(r.r) <= 0)
    ) {
      setError('Укажи вес и целое число повторений.');
      return;
    }
    if (
      !change((x) => {
        x.startedAt ??= Date.now();
        Object.assign(x.ex[i].rows[j], { done: !r.done, logged: r.done ? undefined : Date.now() });
      })
    )
      return;
    if (r.done) {
      setEnd(0);
      return;
    }
    const p = pair(i),
      other = p >= 0 ? session.ex[p].rows[j] : undefined;
    const alternate = other && !other.done ? { ei: p, ri: j } : null;
    setEnd(
      alternate ? 0 : Date.now() + ((p >= 0 ? session.ex[Math.min(i, p)].rest : e.rest) ?? s?.rest ?? 90) * 1000,
    );
    const next = alternate || order.find((v) => !(v.ei === i && v.ri === j) && !session.ex[v.ei].rows[v.ri].done);
    setExpandedCards((v) => {
      const copy = { ...v };
      delete copy[cardId(i)];
      return copy;
    });
    if (next && cardId(next.ei) !== cardId(i)) jump(next.ei, next.ri);
    else if (next)
      requestAnimationFrame(() =>
        document
          .getElementById('work-set-' + next.ei + '-' + next.ri)
          ?.scrollIntoView({ block: 'center', behavior: scrollMotion() }),
      );
  }
  const cardId = (i: number) => {
    const pi = pair(i);
    return key + '|' + (session.ex[pi >= 0 ? Math.min(i, pi) : i].id || String(pi >= 0 ? Math.min(i, pi) : i));
  };
  const cardDone = (i: number) => {
    const pi = pair(i);
    return [i, ...(pi >= 0 ? [pi] : [])].every(
      (k) => session.ex[k].rows.length > 0 && session.ex[k].rows.every((r) => r.done),
    );
  };
  const isOpen = (i: number) => expandedCards[cardId(i)] ?? !cardDone(i);
  function jump(i: number, j?: number) {
    setExpandedCards((v) => ({ ...v, [cardId(i)]: true }));
    requestAnimationFrame(() =>
      requestAnimationFrame(() =>
        document
          .getElementById(
            j === undefined ? 'work-ex-' + (pair(i) >= 0 ? Math.min(i, pair(i)) : i) : 'work-set-' + i + '-' + j,
          )
          ?.scrollIntoView({ block: 'center', behavior: scrollMotion() }),
      ),
    );
  }
  function disclosure(i: number, label: string) {
    const pi = pair(i),
      rr = [...session.ex[i].rows, ...(pi >= 0 ? session.ex[pi].rows : [])],
      n = rr.filter((r) => r.done).length;
    return (
      <button
        type="button"
        className="wide workout-disclosure"
        aria-expanded={isOpen(i)}
        onClick={() => setExpandedCards((v) => ({ ...v, [cardId(i)]: !isOpen(i) }))}
      >
        <span>
          {cardDone(i) ? '✓ ' : ''}
          {label}
          <small>
            {n}/{rr.length} подходов · {session.ex[i].reps} повт. ·{' '}
            {Math.round(rr.filter((r) => r.done).reduce((a, r) => a + Number(r.w) * Number(r.r), 0))} кг
          </small>
        </span>
        <span aria-hidden="true">{isOpen(i) ? '⌃' : '⌄'}</span>
      </button>
    );
  }
  const total = session.ex.reduce((n, e) => n + e.rows.length, 0),
    done = session.ex.reduce((n, e) => n + e.rows.filter((r) => r.done).length, 0);
  function restoreRemoval() {
    if (undo?.key !== key) return;
    if (
      change((x) => {
        if (x.finished) throw Error();
        x.ex.splice(Math.min(undo.index, x.ex.length), 0, undo.exercise);
      })
    )
      setUndo(null);
  }
  async function removeExercise(index: number) {
    const exercise = session.ex[index];
    if (!exercise || session.ex.length <= 1) return false;
    const completed = exercise.rows.filter((row) => row.done).length;
    if (
      !(await ask(
        completed
          ? 'Удалить упражнение и ' + completed + ' выполненных подходов?'
          : 'Убрать упражнение только из этой тренировки?',
      ))
    )
      return false;
    if (
      !change((x) => {
        if (x.ex.length <= 1 || x.finished) throw Error();
        x.ex.splice(index, 1);
      })
    )
      return false;
    setUndo({ key, index, exercise: structuredClone(exercise) });
    return true;
  }
  const previousSession = focus
    ? Object.values(s.sessions)
        .filter((item) => item.finished && item.date < date && item.plan === p.id && item.day === d.id)
        .sort((a, b) => b.date.localeCompare(a.date))[0]
    : undefined;
  if (focus && (!session.finished || summaryKey === key))
    return (
      <FocusWorkout
        key={key}
        sessionKey={key}
        catalog={catalog}
        title={session.name}
        finished={session.finished}
        elapsed={
          session.startedAt === undefined
            ? undefined
            : Math.floor(Math.max(0, (session.endedAt ?? Date.now()) - session.startedAt) / 1000)
        }
        previousVolume={previousSession && volume(previousSession)}
        bestWeight={(name) => assisted(name) ? 0 :
          Object.values(s.sessions)
            .filter((item) => item.finished && item.date < date)
            .flatMap((item) => item.ex)
            .filter((item) => identity(item.name) === identity(name))
            .flatMap((item) => item.rows)
            .reduce(
              (best, row) =>
                row.done && (!row.kind || row.kind === 'work') ? Math.max(best, Number(row.w) || 0) : best,
              0,
            )
        }
        note={(index, value) =>
          change((x) => {
            if (x.finished) throw Error();
            x.ex[index].note = value;
          })
        }
        remove={removeExercise}
        removal={undo?.key === key ? undo.exercise.name : undefined}
        restoreRemoval={restoreRemoval}
        dismissRemoval={() => setUndo(null)}
        awake={awake}
        setAwake={setAwake}
        wakeStatus={wakeStatus}
        undo={(i, j) =>
          change((x) => {
            if (x.finished || !x.ex[i]?.rows[j]?.done) throw Error();
            x.ex[i].rows[j].done = false;
          })
        }
        replace={(i, name) => {
          return change((x) => {
            if (x.finished) throw Error();
            replaceMove(x.ex as Saved['ex'], i, name);
          });
        }}
        previous={(name, j) =>
          Object.values(s.sessions)
            .filter((v) => v.finished && v.date < date)
            .sort((a, b) => b.date.localeCompare(a.date))
            .flatMap((v) => v.ex)
            .find((v) => identity(v.name) === identity(name))
            ?.rows.filter((r) => r.done)
            .find((_, i) => i === j)
        }
        ex={session.ex}
        order={order}
        left={left}
        error={error}
        close={() => toggleFocus(false)}
        adjust={(seconds) => setEnd((v) => (seconds === 0 ? 0 : Math.max(0, (v || Date.now()) + seconds * 1000)))}
        save={(i, j, w, r, result) => {
          if (
            result
              ? !Number.isFinite(result.seconds) ||
                result.seconds <= 0 ||
                [result.distance, result.resistance].some((v) => v !== undefined && (!Number.isFinite(v) || v < 0))
              : !w.trim() ||
                !r.trim() ||
                !Number.isFinite(Number(w)) ||
                Number(w) < 0 ||
                !Number.isInteger(Number(r)) ||
                Number(r) <= 0
          ) {
            setError('Укажи корректный вес и повторения');
            return false;
          }
          if (
            !change((x) => {
              if (x.finished || x.ex[i].rows[j].done) throw Error();
              x.startedAt ??= Date.now();
              Object.assign(x.ex[i].rows[j], { w, r, done: true, logged: Date.now(), ...result });
            })
          )
            return false;
          const pi = pair(i);
          const other = pi >= 0 ? session.ex[pi].rows[j] : undefined;
          setEnd(
            (other && !other.done) || modeOf(session.ex[i]) === 'cardio'
              ? 0
              : Date.now() +
                  ((pi >= 0 ? session.ex[Math.min(i, pi)].rest : session.ex[i].rest) ?? s.rest ?? 90) * 1000,
          );
          return true;
        }}
        add={(i) =>
          change((x) => {
            x.ex[i].rows.push(blank());
            const pi = pair(i);
            if (pi >= 0) x.ex[pi].rows.push(blank());
          })
        }
        finish={() => {
          if (
            change((x) => {
              x.finished = true;
              x.endedAt = Date.now();
            })
          ) {
            setEnd(0);
            setSummaryKey(key);
            return true;
          }
          return false;
        }}
      />
    );
  return (
    <section className="gym-workout-journal">
      {historyName && <ExerciseHistory name={historyName} close={() => setHistoryName('')} />}
      <ScreenHeading title={d.name} />
      {!session.finished && (
        <Button tone="primary" icon="lift" className="gym-full-button" onClick={() => toggleFocus(true)}>
          Пошаговая тренировка
        </Button>
      )}
      <div className="card workout-summary">
        <small>{p.name}</small>
        <h2>
          {done} из {total} подходов
        </h2>
        <ProgressBar max={total} value={done} label="Выполнено подходов" />
        <p>
          {session.finished ? 'Тренировка завершена' : done === 0 ? 'Готов к тренировке' : 'Тренировка в процессе'}
        </p>
        {!session.finished && s.sessions[key] && (
          <details>
            <summary>Действия с тренировкой</summary>
            <button
              className="wide gym-destructive"
              onClick={async () => {
                if (!(await confirmDraftRemoval())) return;
                try {
                  await removeDraft(key, snapshot);
                  setEnd(0);
                  setUndo(null);
                  setPicker(null);
                  setError('');
                  setRev((n) => n + 1);
                  window.scrollTo(0, 0);
                } catch {
                  setError('Не удалось отменить тренировку');
                }
              }}
            >
              Отменить тренировку
            </button>
          </details>
        )}
        {session.finished && (
          <div className="workoutInfo">
            <div>
              <small>Тоннаж</small>
              <b>
                {session.ex
                  .flatMap((e) => e.rows)
                  .filter((r) => r.done)
                  .reduce((n, r) => n + Number(r.w) * Number(r.r), 0)
                  .toLocaleString('ru-RU')}{' '}
                кг
              </b>
            </div>
            <div>
              <small>Упражнений</small>
              <b>
                {session.ex.filter((e) => e.rows.some((r) => r.done)).length} / {session.ex.length}
              </b>
            </div>
          </div>
        )}
      </div>
      <label className="card row">
        <input type="checkbox" checked={awake} onChange={(e) => setAwake(e.target.checked)} /> Не выключать экран
      </label>
      {awake && <p className="muted">{wakeStatus}</p>}
      <button
        className="primary wide"
        disabled={nextEx < 0 || session.finished}
        onClick={() => jump(nextEx, nextRow)}
      >
        К следующему подходу
      </button>
      <div className="card workout-nav">
        <small>
          Упражнения · {session.ex.filter((_, i) => cardDone(i)).length}/{session.ex.length}
        </small>
        <div className="workout-nav-grid">
          {session.ex.map((e, i) => (
            <button
              key={e.id || i}
              className={cardDone(i) ? 'done' : i === nextEx ? 'primary' : ''}
              aria-label={e.name}
              onClick={() => jump(i)}
            >
              {cardDone(i) ? '✓' : i + 1}
            </button>
          ))}
        </div>
      </div>
      {error && <p role="alert">{error}</p>}
      {undo?.key === key && !session.finished && (
        <UndoToast
          key={undo.exercise.id}
          message={'Удалено: ' + undo.exercise.name}
          onUndo={restoreRemoval}
          onDismiss={() => setUndo(null)}
        />
      )}
      <label>
        Дата
        <button className="wide workout-date" onClick={() => setCalendarOpen(true)}>
          {new Date(date + 'T12:00:00').toLocaleDateString('ru-RU', {
            day: 'numeric',
            month: 'long',
            year: 'numeric',
          })}{' '}
          ▾
        </button>
      </label>
      {calendarOpen && (
        <Sheet title="Календарь тренировок" onClose={() => setCalendarOpen(false)}>
          <Calendar
            initialDate={date}
            onPick={(value) => {
              setPicker(null);
              setDate(value);
              setCalendarOpen(false);
            }}
            open={(value, plan, dayId) => {
              setPicker(null);
              setContext({ date: value, plan, day: dayId, explicit: true });
              setCalendarOpen(false);
            }}
          />
        </Sheet>
      )}
      <div className="row">
        {p.days.map((x) => (
          <button
            key={x.id}
            className={x.id === d.id ? 'primary' : ''}
            onClick={() => {
              setPicker(null);
              setDay(x.id);
            }}
          >
            {x.name}
          </button>
        ))}
      </div>
      {left > 0 && (
        <div className="gym-card row rest-dock" role="status">
          <Icon name="timer" />
          <b>
            Отдых {Math.floor(left / 60)}:{String(left % 60).padStart(2, '0')}
          </b>
          <Button onClick={() => setEnd((n) => n + 30000)}>+30 с</Button>
          <Button tone="quiet" onClick={() => setEnd(0)}>
            Стоп
          </Button>
        </div>
      )}
      {session.ex.map((e, i) => {
        const pi = pair(i);
        if (pi >= 0 && pi < i) return null;
        if (pi >= 0) {
          const other = session.ex[pi];
          return (
            <article className="card workoutCard" id={'work-ex-' + i} key={e.id}>
              {disclosure(i, e.name + ' + ' + other.name)}
              <div hidden={!isOpen(i)}>
                <div className="eyebrow">Суперсет</div>
                {Array.from({ length: Math.max(e.rows.length, other.rows.length) }, (_, j) => (
                  <div className="superset-round" key={j}>
                    <b>Раунд {j + 1}</b>
                    {[i, pi].map((ei, k) => {
                      const ex = session.ex[ei],
                        r = ex.rows[j];
                      const prev = Object.values(s.sessions)
                        .filter((v) => v.finished && v.date < date)
                        .sort((a, b) => b.date.localeCompare(a.date))
                        .flatMap((v) => v.ex)
                        .find((v) => identity(v.name) === identity(ex.name))?.rows[j];
                      return (
                        <div key={ei}>
                          <small>
                            {k === 0 ? 'А' : 'Б'}. {ex.name}
                          </small>
                          <button onClick={() => setHistoryName(ex.name)}>↗ История</button>
                          {r ? (
                            <div
                              className={'set ' + (ei === nextEx && j === nextRow ? 'current-set' : '')}
                              id={'work-set-' + ei + '-' + j}
                            >
                              <small>{j + 1}</small>
                              {(['w', 'r'] as const).map((field) => (
                                <input
                                  key={field}
                                  type="number"
                                  min="0"
                                  step={field === 'w' ? '0.25' : '1'}
                                  placeholder={prev?.done ? String(prev[field]) : field === 'w' ? 'КГ' : 'ПОВТ.'}
                                  aria-label={ex.name + ' ' + (field === 'w' ? 'вес' : 'повторения')}
                                  value={r[field]}
                                  disabled={session.finished || r.done}
                                  onChange={(ev) =>
                                    change((x) => {
                                      x.ex[ei].rows[j][field] = ev.target.value;
                                    })
                                  }
                                />
                              ))}
                              <button
                                className={r.done ? 'done' : ''}
                                disabled={session.finished}
                                onClick={() => complete(ei, j)}
                                aria-label={r.done ? 'Отменить выполнение' : 'Выполнено'}
                              >
                                {r.done ? <Check /> : '○'}
                              </button>
                              <small />
                            </div>
                          ) : (
                            <p className="muted">Нет подхода в этом раунде</p>
                          )}
                          {prev?.done && (
                            <small className="muted">
                              Прошлый: {prev.w} × {prev.r}
                            </small>
                          )}
                          {r && (
                            <details>
                              <summary>Тип подхода и RIR</summary>
                              <div className="row set-meta">
                                <small>#{j + 1}</small>
                                <select
                                  disabled={session.finished || r.done}
                                  value={r.kind || 'work'}
                                  onChange={(ev) =>
                                    change((x) => {
                                      x.ex[ei].rows[j].kind = ev.target.value;
                                    })
                                  }
                                >
                                  <option value="work">Рабочий</option>
                                  <option value="warmup">Разминка</option>
                                  <option value="drop">Дроп-сет</option>
                                </select>
                                <select
                                  disabled={session.finished || r.done}
                                  value={r.rir ?? ''}
                                  onChange={(ev) =>
                                    change((x) => {
                                      x.ex[ei].rows[j].rir = ev.target.value;
                                    })
                                  }
                                >
                                  <option value="">RIR —</option>
                                  {[0, 1, 2, 3, 4, 5].map((n) => (
                                    <option key={n} value={n}>
                                      RIR {n}
                                    </option>
                                  ))}
                                </select>
                              </div>
                            </details>
                          )}
                        </div>
                      );
                    })}
                    {!session.finished &&
                      j === Math.max(e.rows.length, other.rows.length) - 1 &&
                      Math.max(e.rows.length, other.rows.length) > 1 &&
                      ![e.rows[j], other.rows[j]].some((r) => r?.done) && (
                        <button
                          onClick={() =>
                            change((x) => {
                              for (const k of [i, pi])
                                if (x.ex[k].rows.length > 1 && x.ex[k].rows[j] && !x.ex[k].rows[j].done)
                                  x.ex[k].rows.splice(j, 1);
                            })
                          }
                        >
                          Удалить последний раунд
                        </button>
                      )}
                  </div>
                ))}
                {[i, pi].map((k) => (
                  <label key={k}>
                    Заметка: {session.ex[k].name}
                    <input
                      disabled={session.finished}
                      value={session.ex[k].note || ''}
                      onChange={(ev) =>
                        change((x) => {
                          x.ex[k].note = ev.target.value;
                        })
                      }
                    />
                  </label>
                ))}
                {!session.finished && (
                  <>
                    <button
                      className="wide"
                      onClick={() =>
                        change((x) => {
                          const a = x.ex[i].rows,
                            b = x.ex[pi].rows;
                          while (a.length < b.length) a.push(blank());
                          while (b.length < a.length) b.push(blank());
                          a.push(blank());
                          b.push(blank());
                        })
                      }
                    >
                      + Добавить раунд
                    </button>
                    <label>
                      Отдых между раундами
                      <select
                        value={e.rest ?? ''}
                        onChange={(ev) =>
                          change((x) => {
                            if (ev.target.value === '') delete x.ex[i].rest;
                            else x.ex[i].rest = Number(ev.target.value);
                          })
                        }
                      >
                        <option value="">Общий ({s.rest || 90} с)</option>
                        {[30, 45, 60, 90, 120, 150, 180, 240, 300].map((n) => (
                          <option key={n} value={n}>
                            {n} с
                          </option>
                        ))}
                      </select>
                    </label>
                    <button
                      onClick={() =>
                        change((x) => {
                          delete x.ex[i].superset;
                          delete x.ex[pi].superset;
                        })
                      }
                    >
                      Разъединить упражнения
                    </button>
                  </>
                )}
              </div>
            </article>
          );
        }
        const prev = Object.values(s.sessions)
          .filter((x) => x.finished && x.date < date)
          .sort((a, b) => b.date.localeCompare(a.date))
          .flatMap((x) => x.ex)
          .find((x) => identity(x.name) === identity(e.name));
        const advice = prev ? recommend(prev, cfg, e) : null;
        return (
          <article className="card workoutCard" id={'work-ex-' + i} key={e.id || e.name + '-' + i}>
            {disclosure(i, e.name)}
            <div hidden={!isOpen(i)}>
              <div className="row" style={{ justifyContent: 'space-between' }}>
                <div className="row workout-tools">
                  <Button icon="history" aria-label="История упражнения" onClick={() => setHistoryName(e.name)} />
                  <button
                    aria-label="Техника и фотографии"
                    title="Техника и фотографии"
                    aria-expanded={tech === cardId(i)}
                    onClick={() => setTech((v) => (v === cardId(i) ? '' : cardId(i)))}
                  >
                    <Eye />
                  </button>
                </div>
                {!session.finished && (
                  <details className="exercise-menu">
                    <summary aria-label={'Действия: ' + e.name}>•••</summary>
                    <div
                      className="exercise-actions"
                      onClick={(ev) => {
                        const target = ev.target as HTMLElement;
                        if (target.closest('button:not(:disabled)'))
                          ev.currentTarget.closest('details')?.removeAttribute('open');
                      }}
                    >
                      <button
                        disabled={i === 0}
                        onClick={() =>
                          change((x) => {
                            [x.ex[i - 1], x.ex[i]] = [x.ex[i], x.ex[i - 1]];
                          })
                        }
                      >
                        ↑ Переместить выше
                      </button>
                      <button
                        disabled={i === session.ex.length - 1}
                        onClick={() =>
                          change((x) => {
                            [x.ex[i + 1], x.ex[i]] = [x.ex[i], x.ex[i + 1]];
                          })
                        }
                      >
                        ↓ Переместить ниже
                      </button>
                      <button onClick={() => setPicker({ index: i, name: '', sets: e.rows.length, reps: e.reps })}>
                        Заменить упражнение
                      </button>
                      <button
                        className="danger"
                        disabled={session.ex.length <= 1}
                        onClick={() => void removeExercise(i)}
                      >
                        Убрать упражнение
                      </button>
                    </div>
                  </details>
                )}
              </div>
              {e.superset && session.ex.filter((v) => v.superset === e.superset).length === 2 && (
                <p className="muted">
                  Суперсет · {session.ex.find((v) => v.id !== e.id && v.superset === e.superset)?.name}
                </p>
              )}
              {tech === cardId(i) && (
                <div>
                  <ExerciseArt name={e.name} />
                  <a
                    className="techVideo"
                    href={
                      'https://www.youtube.com/results?search_query=' +
                      encodeURIComponent(e.name + ' техника упражнения')
                    }
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    Видео техники ↗
                  </a>
                </div>
              )}
              <p className="muted">
                Прошлый результат:{' '}
                {prev?.rows
                  .filter((r) => r.done)
                  .map((r) => r.w + ' × ' + r.r)
                  .join(' · ') || '—'}
              </p>
              {advice && <p>Рекомендация: {advice.weight} кг</p>}
              {prev && (
                <button
                  disabled={session.finished}
                  onClick={() =>
                    change((x) => {
                      x.ex[i].rows.forEach((r, j) => {
                        if (!r.done && prev.rows[j]?.done) {
                          if (r.w === '') r.w = prev.rows[j].w;
                          if (r.r === '') r.r = prev.rows[j].r;
                        }
                      });
                    })
                  }
                >
                  Заполнить пустые поля по прошлой тренировке
                </button>
              )}
              <div className="set">
                <small>№</small>
                <small>КГ</small>
                <small>ПОВТ.</small>
                <small>ГОТОВО</small>
                <small />
              </div>
              {e.rows.map((r, j) => (
                <div
                  className={'set ' + (i === nextEx && j === nextRow ? 'current-set' : '')}
                  id={'work-set-' + i + '-' + j}
                  key={j}
                >
                  <small>
                    {j + 1}
                    {r.kind === 'warmup' && <span className="previous-set">Разм.</span>}
                    {r.kind === 'drop' && <span className="previous-set">Дроп</span>}
                    {prev?.rows[j]?.done && (
                      <span className="previous-set">
                        {prev.rows[j].w}×{prev.rows[j].r}
                      </span>
                    )}
                  </small>
                  {(['w', 'r'] as const).map((k) => (
                    <input
                      key={k}
                      aria-label={k === 'w' ? 'Вес' : 'Повторения'}
                      placeholder={String(prev?.rows[j]?.[k] ?? '')}
                      type="number"
                      min="0"
                      step={k === 'w' ? '0.25' : '1'}
                      disabled={session.finished || r.done}
                      value={r[k]}
                      onChange={(ev) =>
                        change((x) => {
                          x.ex[i].rows[j][k] = ev.target.value;
                        })
                      }
                    />
                  ))}
                  <button
                    disabled={session.finished}
                    aria-label={r.done ? 'Отменить выполнение' : 'Отметить подход выполненным'}
                    className={r.done ? 'done' : ''}
                    onClick={() => {
                      if (
                        !r.done &&
                        (r.w === '' ||
                          r.r === '' ||
                          !Number.isFinite(Number(r.w)) ||
                          Number(r.w) < 0 ||
                          !Number.isInteger(Number(r.r)) ||
                          Number(r.r) <= 0)
                      ) {
                        setError('Укажи вес (0 для собственного веса) и целое число повторений.');
                        return;
                      }
                      const saved = change((x) => {
                        x.startedAt ??= Date.now();
                        Object.assign(x.ex[i].rows[j], { done: !r.done, logged: r.done ? undefined : Date.now() });
                      });
                      if (saved && !r.done) {
                        const partnerIndex = e.superset
                          ? session.ex.findIndex((v, ei) => ei !== i && v.superset === e.superset)
                          : -1;
                        const partner = partnerIndex >= 0 ? session.ex[partnerIndex] : undefined;
                        const paired = partner?.rows[j];
                        const alternate = paired && !paired.done ? { ei: partnerIndex, ri: j } : null;
                        setEnd(alternate ? 0 : Date.now() + (e.rest ?? s.rest ?? 90) * 1000);
                        const next =
                          alternate ||
                          session.ex
                            .flatMap((ex, ei) => ex.rows.map((row, ri) => ({ row, ei, ri })))
                            .find((v) => !v.row.done && (v.ei !== i || v.ri !== j));
                        setExpandedCards((v) => {
                          const copy = { ...v };
                          delete copy[cardId(i)];
                          return copy;
                        });
                        if (next && cardId(next.ei) !== cardId(i)) jump(next.ei, next.ri);
                        else if (next)
                          requestAnimationFrame(() =>
                            document
                              .getElementById('work-set-' + next.ei + '-' + next.ri)
                              ?.scrollIntoView({ block: 'center', behavior: scrollMotion() }),
                          );
                      }
                    }}
                  >
                    {r.done ? <Check /> : '○'}
                  </button>
                  <button
                    aria-label={'Удалить подход ' + (j + 1)}
                    disabled={session.finished || e.rows.length <= 1 || r.done}
                    onClick={() =>
                      change((x) => {
                        x.ex[i].rows.splice(j, 1);
                      })
                    }
                  >
                    −
                  </button>
                </div>
              ))}
              <button
                disabled={session.finished}
                onClick={() =>
                  change((x) => {
                    x.ex[i].rows.push(blank());
                  })
                }
              >
                + Подход
              </button>
              <details className="set-options">
                <summary>Дополнительные настройки</summary>
                <label>
                  Суперсет с упражнением
                  <select
                    disabled={session.finished}
                    value={
                      session.ex.find((v) => v.id !== e.id && e.superset && v.superset === e.superset)?.id || ''
                    }
                    onChange={(ev) => {
                      const partner = ev.target.value;
                      change((x) => {
                        const current = x.ex[i];
                        const other = x.ex.find((v) => v.id === partner);
                        const groups = [current.superset, other?.superset].filter(Boolean);
                        x.ex.forEach((v) => {
                          if (v.superset && groups.includes(v.superset)) delete v.superset;
                        });
                        if (other && other !== current) {
                          const id = crypto.randomUUID();
                          current.superset = id;
                          other.superset = id;
                        }
                      });
                    }}
                  >
                    <option value="">Без суперсета</option>
                    {session.ex
                      .filter((v) => v.id !== e.id)
                      .map((v) => (
                        <option key={v.id} value={v.id}>
                          {v.name}
                        </option>
                      ))}
                  </select>
                </label>
                <label>
                  Отдых после подхода
                  <select
                    disabled={session.finished}
                    value={e.rest ?? ''}
                    onChange={(ev) =>
                      change((x) => {
                        if (ev.target.value === '') delete x.ex[i].rest;
                        else x.ex[i].rest = Number(ev.target.value);
                      })
                    }
                  >
                    <option value="">Общий ({s.rest || 90} с)</option>
                    {[30, 45, 60, 90, 120, 150, 180, 240, 300].map((n) => (
                      <option key={n} value={n}>
                        {n} с
                      </option>
                    ))}
                  </select>
                </label>
                {e.rows.map((r, j) => (
                  <div className="row set-meta" key={j}>
                    <small>#{j + 1}</small>
                    <select
                      aria-label={'Тип подхода ' + (j + 1)}
                      disabled={session.finished || r.done}
                      value={r.kind || 'work'}
                      onChange={(ev) =>
                        change((x) => {
                          x.ex[i].rows[j].kind = ev.target.value;
                        })
                      }
                    >
                      <option value="work">Рабочий</option>
                      <option value="warmup">Разминка</option>
                      <option value="drop">Дроп-сет</option>
                    </select>
                    <select
                      aria-label={'Запас повторений ' + (j + 1)}
                      disabled={session.finished || r.done}
                      value={r.rir ?? ''}
                      onChange={(ev) =>
                        change((x) => {
                          x.ex[i].rows[j].rir = ev.target.value;
                        })
                      }
                    >
                      <option value="">RIR —</option>
                      {[0, 1, 2, 3, 4, 5].map((n) => (
                        <option key={n} value={n}>
                          RIR {n}
                        </option>
                      ))}
                    </select>
                  </div>
                ))}
                <small>RIR — сколько повторений осталось в запасе.</small>
                <label>
                  Заметка
                  <input
                    disabled={session.finished}
                    value={e.note || ''}
                    onChange={(ev) =>
                      change((x) => {
                        x.ex[i].note = ev.target.value;
                      })
                    }
                  />
                </label>
              </details>
            </div>
          </article>
        );
      })}
      {!session.finished && (
        <button className="wide" onClick={() => setPicker({ index: -1, name: '', sets: 3, reps: '8–12' })}>
          + Добавить упражнение
        </button>
      )}
      {picker && !session.finished && (
        <Sheet
          title={picker.index < 0 ? 'Добавить упражнение' : 'Заменить упражнение'}
          onClose={() => setPicker(null)}
        >
          <form
            onSubmit={async (ev) => {
              ev.preventDefault();
              if (
                !picker.name.trim() ||
                !picker.reps.trim() ||
                !Number.isInteger(picker.sets) ||
                picker.sets < 1 ||
                picker.sets > 30
              )
                return;
              const old = session.ex[picker.index];
              if (
                old?.rows.some((r) => r.done) &&
                !(await ask('Сохранить выполненные подходы отдельно и заменить оставшиеся?'))
              )
                return;
              const item = {
                ...defaults(picker.name.trim()),
                id: crypto.randomUUID(),
                name: picker.name.trim(),
                sets: picker.sets,
                reps: picker.reps.trim(),
                rows: Array.from({ length: picker.sets }, blank),
              };
              if (
                change((x) => {
                  if (x.finished) throw Error();
                  if (picker.index < 0) x.ex.push(item);
                  else replaceMove(x.ex as Saved['ex'], picker.index, item.name, item.sets, item.reps);
                })
              )
                setPicker(null);
            }}
          >
            <p className="muted">Только для текущей тренировки.</p>
            <ExerciseSelect
              initialGroup={picker.index >= 0 ? classify(session.ex[picker.index].name) : undefined}
              names={catalog.filter((n) => n !== session.ex[picker.index]?.name)}
              value={picker.name}
              onChange={(name) => setPicker({ ...picker, name })}
            />
            <label>
              Подходы
              <input
                required
                type="number"
                min="1"
                max="30"
                value={picker.sets}
                onChange={(ev) => setPicker({ ...picker, sets: Number(ev.target.value) })}
              />
            </label>
            <label>
              Повторения
              <input
                required
                value={picker.reps}
                onChange={(ev) => setPicker({ ...picker, reps: ev.target.value })}
              />
            </label>
            <Button tone="primary" className="gym-full-button" type="submit">
              Сохранить
            </Button>
          </form>
        </Sheet>
      )}
      <button
        className="primary wide"
        onClick={async () => {
          if (
            !session.finished &&
            (!done ||
              (done < total &&
                !(await ask('Завершить тренировку? Осталось подходов: ' + (total - done), 'Завершить'))))
          )
            return;
          if (
            change((x) => {
              x.finished = !x.finished;
              if (x.finished) x.endedAt = Date.now();
              else delete x.endedAt;
            })
          ) {
            setEnd(0);
            setUndo(null);
            window.scrollTo({ top: 0, behavior: scrollMotion() });
          }
        }}
      >
        {session.finished ? 'Возобновить' : 'Завершить тренировку'}
      </button>
    </section>
  );
}
