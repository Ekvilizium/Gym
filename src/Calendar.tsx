import { CalendarPlan, Trash } from './Planner';
import { settings, weekday } from './training';
import { Button } from './design/components';
import { ScreenHeading } from './design/screens';
import { readDiaryRaw } from './diary-store.js';
import { removeDraft, confirmDraftRemoval, clearDraftTimer } from './drafts';
import { useState } from 'react';
import { volume, Session } from './engine';
type Entry = Session & { plan?: string; day?: string; name?: string };
type Plan = { id: string; name: string; days: { id: string; name: string }[] };
const iso = (d: Date) => d.toLocaleDateString('sv-SE');
const today = () => iso(new Date());
export default function Calendar({
  open,
  initialDate,
  onPick,
}: {
  open: (date: string, plan: string, day: string) => void;
  initialDate?: string;
  onPick?: (date: string) => void;
}) {
  const [, refresh] = useState(0);
  const [error, setError] = useState('');
  const [month, setMonth] = useState(() => new Date((initialDate || today()).slice(0, 7) + '-01T12:00:00')),
    [selected, setSelected] = useState(() => initialDate || today());
  const state = JSON.parse(readDiaryRaw() || '{}') as {
    sessions?: Record<string, Entry>;
    plans?: Plan[];
    active?: string;
  };
  const plans = state.plans || [],
    active = plans.find((p) => p.id === state.active) || plans[0];
  const entries = Object.entries(state.sessions || {});
  const byDate = new Map<string, [string, Entry][]>();
  for (const item of entries) {
    const d = item[1].date;
    if (!byDate.has(d)) byDate.set(d, []);
    byDate.get(d)!.push(item);
  }
  const first = (month.getDay() + 6) % 7,
    days = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
  const cfg = settings();
  const dates = Array.from({ length: Math.ceil((first + days) / 7) * 7 }, (_, i) =>
    iso(new Date(month.getFullYear(), month.getMonth(), i - first + 1)),
  );
  const current = entries.filter(
    ([, s]) => s.date.slice(0, 7) === iso(month).slice(0, 7) && s.finished && s.date <= today(),
  );
  const shift = (n: number) => setMonth((m) => new Date(m.getFullYear(), m.getMonth() + n, 1));
  return (
    <section className="gym-calendar">
      {!onPick && <ScreenHeading title="Календарь тренировок" />}
      <div className="card">
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <Button icon="back" aria-label="Предыдущий месяц" onClick={() => shift(-1)} />
          <b>{month.toLocaleDateString('ru-RU', { month: 'long', year: 'numeric' })}</b>
          <Button icon="next" aria-label="Следующий месяц" onClick={() => shift(1)} />
        </div>
        <div className="calendar-grid">
          {['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'].map((d) => (
            <small key={d}>{d}</small>
          ))}
          {dates.map((d) => {
            const rows = byDate.get(d) || [],
              done = rows.some(([, s]) => s.finished);
            return (
              <button
                key={d}
                aria-label={d + (done ? ', завершена тренировка' : rows.length ? ', черновик' : '')}
                aria-pressed={selected === d}
                className={
                  'calendar-day ' +
                  (selected === d ? 'primary ' : '') +
                  (d.slice(0, 7) !== iso(month).slice(0, 7) ? 'outside ' : '') +
                  (d === today() ? 'calendar-today' : '')
                }
                onClick={() => setSelected(d)}
              >
                {Number(d.slice(-2))}
                <span
                  className={
                    done
                      ? 'calendar-dot completed'
                      : rows.length
                        ? 'calendar-dot draft'
                        : cfg.calendar?.[d]?.length ||
                            active?.days.some((x) => weekday(x) === new Date(d).getUTCDay())
                          ? 'calendar-dot planned'
                          : 'calendar-dot'
                  }
                />
              </button>
            );
          })}
        </div>
        <p className="muted">● Завершена · ○ Черновик</p>
        <button
          onClick={() => {
            setMonth(new Date(new Date().getFullYear(), new Date().getMonth(), 1));
            setSelected(today());
          }}
        >
          Сегодня
        </button>
      </div>
      {onPick && (
        <button className="primary wide" onClick={() => onPick(selected)}>
          Выбрать {new Date(selected + 'T12:00:00').toLocaleDateString('ru-RU')}
        </button>
      )}
      <div className="grid">
        <div className="metric">
          <small>За месяц</small>
          <b>{current.length}</b>
        </div>
        <div className="metric">
          <small>Тоннаж, кг</small>
          <b>{Math.round(current.reduce((n, [, s]) => n + volume(s), 0)).toLocaleString('ru-RU')}</b>
        </div>
      </div>
      {error && <p role="alert">{error}</p>}
      <h2>
        {new Date(selected + 'T12:00:00').toLocaleDateString('ru-RU', {
          day: 'numeric',
          month: 'long',
          weekday: 'long',
        })}
      </h2>
      {(byDate.get(selected) || []).map(([key, s]) => {
        const [, pid, did] = key.split('|');
        const p = plans.find((p) => p.id === (s.plan || pid)),
          d = p?.days.find((d) => d.id === (s.day || did));
        return (
          <article className="card" key={key}>
            <h3>{s.name || d?.name || 'Тренировка'}</h3>
            <p>
              {s.finished ? 'Завершена' : 'Черновик'} · {s.ex.flatMap((e) => e.rows).filter((r) => r.done).length}{' '}
              подходов · {Math.round(volume(s))} кг
            </p>
            {s.finished && !onPick && <Trash id={key} />}
            {(p && d) || did.startsWith('run-') ? (
              <button onClick={() => open(selected, pid, did)}>Открыть тренировку</button>
            ) : (
              <details>
                <summary>Результаты</summary>
                {s.ex.map((e, i) => (
                  <p key={i}>
                    {e.name}:{' '}
                    {e.rows
                      .filter((r) => r.done)
                      .map((r) => ('seconds' in r ? r.seconds + ' сек.' : r.w + ' × ' + r.r))
                      .join(' · ') || '—'}
                  </p>
                ))}
              </details>
            )}
            {!s.finished && (
              <Button
                className="gym-destructive"
                tone="quiet"
                onClick={async () => {
                  const expected = readDiaryRaw();
                  if (!(await confirmDraftRemoval())) return;
                  try {
                    await removeDraft(key, expected);
                    clearDraftTimer(key);
                    setError('');
                    refresh((n) => n + 1);
                  } catch {
                    setError('Не удалось отменить тренировку');
                  }
                }}
              >
                Отменить тренировку
              </Button>
            )}
          </article>
        );
      })}
      {!byDate.has(selected) && <p className="muted">Нет записей на этот день.</p>}
      {!onPick && <CalendarPlan key={selected} date={selected} open={open} />}
      {active && selected <= today() && (
        <div className="card">
          <h3>Начать тренировку</h3>
          {active.days.map((d) => (
            <button className="wide" key={d.id} onClick={() => open(selected, active.id, d.id)}>
              {d.name}
            </button>
          ))}
        </div>
      )}
    </section>
  );
}
