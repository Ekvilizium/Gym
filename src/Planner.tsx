import { assisted } from './engine';
import { createPortal } from 'react-dom';
import { reminder } from './exports';
import { useState } from 'react';
import { Button, Card, Sheet } from './design/components';
import { selectWorkout, today } from './workout-context';
import {
  diary,
  settings,
  update,
  completed,
  minutes,
  estimate,
  shorten,
  phase,
  prepare,
  baseGym,
  gym,
  identity,
  choose,
  weekday,
  names,
  shift,
  type Training,
  type Prescription,
} from './training';
import { classify, extras } from './exerciseCatalog';
import { database } from './exerciseDatabase';
import { defaults } from './exerciseMode';
import { ask } from './diary-dialog.js';
import ExerciseSelect from './ExerciseSelect';
const fields = ['Сон', 'Энергия', 'Усталость', 'Боль в мышцах', 'Настроение'];
const gear: Record<string, string> = {
  barbell: 'Штанга',
  dumbbell: 'Гантели',
  machine: 'Тренажёры',
  cable: 'Блоки',
  'body only': 'Свой вес',
  bands: 'Резинки',
  kettlebells: 'Гири',
  other: 'Другое',
  'e-z curl bar': 'EZ-гриф',
  'exercise ball': 'Фитбол',
  'foam roll': 'Ролл',
  'medicine ball': 'Медбол',
};
export function Options({ item, change }: { item: Prescription; change: (v: Prescription) => void }) {
  return (
    <details className="suite">
      <summary>Нагрузка и приоритет</summary>
      <div className="twins">
        {(
          [
            ['priority', 'Приоритет', 5],
            ['rest', 'Отдых, с', 900],
            ['target', 'Цель, кг', 1000],
            ['reserve', 'Запас повторов', 10],
            ['step', 'Шаг, кг', 100],
            ['warmups', 'Разминка, сетов', 10],
          ] as const
        ).map(([id, title, max]) => (
          <label key={id}>
            {title}
            <input
              type="number"
              min="0"
              max={max}
              step="any"
              value={item[id] ?? ''}
              onChange={(ev) =>
                change({
                  [id]: ev.target.value
                    ? Math.min(
                        max,
                        Math.max(
                          0,
                          ['target', 'step'].includes(id) ? +ev.target.value : Math.round(+ev.target.value),
                        ),
                      )
                    : undefined,
                })
              }
            />
          </label>
        ))}
      </div>
      <label>
        Прогрессия
        <select value={item.strategy || 'weight'} onChange={(e) => change({ strategy: e.target.value })}>
          <option value="weight">Повторы, затем вес</option>
          <option value="reps">Только повторы</option>
          <option value="manual">Вручную</option>
        </select>
      </label>
      <label>
        Предпочтительная замена
        <input value={item.alternate || ''} onChange={(e) => change({ alternate: e.target.value })} />
      </label>
      <label>
        <input
          type="checkbox"
          checked={!!item.required}
          onChange={(e) => change({ required: e.target.checked })}
        />{' '}
        Обязательно даже при сокращении
      </label>
    </details>
  );
}
export function TrainingSettings() {
  const [t, set] = useState<Training>(() => structuredClone(settings())),
    [notice, msg] = useState('');
  const list = t.gyms || [baseGym()],
    i = t.gym || 0,
    g = gym(t);
  const patch = (v: Training) => {
    set({ ...t, ...v });
    msg('');
  };
  const change = (v: Partial<typeof g>) => patch({ gyms: list.map((x, j) => (j === i ? { ...g, ...v } : x)) });
  return (
    <Card className="suite">
      <h2>Расписание и залы</h2>
      <label>
        Порядок тренировок
        <select value={t.mode || 'legacy'} onChange={(e) => patch({ mode: e.target.value })}>
          <option value="legacy">С пропусками этой недели</option>
          <option value="fixed">По дням недели</option>
          <option value="cycle">По кругу</option>
          <option value="adaptive">С учётом пропусков</option>
        </select>
      </label>
      <label>
        Цель за 7 дней
        <input
          type="number"
          min={1}
          max={14}
          value={t.goal || 2}
          onChange={(e) => patch({ goal: Math.max(1, Math.min(14, Math.round(+e.target.value))) })}
        />
      </label>
      <label>
        <input type="checkbox" checked={t.auto !== false} onChange={(e) => patch({ auto: e.target.checked })} />{' '}
        Подсказывать рабочий вес
      </label>
      <details>
        <summary>Цикл нагрузки</summary>
        <label>
          Начало
          <input type="date" value={t.start || ''} onChange={(e) => patch({ start: e.target.value })} />
        </label>
        <label>
          Одна строка на неделю, % от числа подходов
          <textarea
            rows={5}
            placeholder={'Адаптация 80%\nРабочая 100%\nРазгрузка 60%'}
            value={t.cycle || ''}
            onChange={(e) => patch({ cycle: e.target.value })}
          />
        </label>
        <small>После последней недели цикл повторяется. Действует на новые тренировки по программе.</small>
      </details>
      <div className="twins">
        <label>
          Зал
          <select value={i} onChange={(e) => patch({ gym: +e.target.value })}>
            {list.map((x, j) => (
              <option key={j} value={j}>
                {x.name}
              </option>
            ))}
          </select>
        </label>
        <Button
          icon="plus"
          onClick={() =>
            patch({ gym: list.length, gyms: [...list, { ...baseGym(), name: 'Зал ' + (list.length + 1) }] })
          }
        >
          Новый зал
        </Button>
      </div>
      <details>
        <summary>Оснащение и исключения</summary>
        <label>
          Название
          <input value={g.name} onChange={(e) => change({ name: e.target.value })} />
        </label>
        <div className="twins">
          <label>
            Гриф, кг
            <select value={g.bar} onChange={(e) => change({ bar: +e.target.value })}>
              {[5, 10, 15, 20, 25].map((n) => (
                <option key={n}>{n}</option>
              ))}
            </select>
          </label>
          <label>
            Шаг гантелей
            <select value={g.step} onChange={(e) => change({ step: +e.target.value })}>
              {[0.5, 1, 2, 2.5, 5].map((n) => (
                <option key={n}>{n}</option>
              ))}
            </select>
          </label>
        </div>
        <label>
          Гантели до, кг
          <input type="number" value={g.max} onChange={(e) => change({ max: Math.max(1, +e.target.value) })} />
        </label>
        <h3>Блины, кг</h3>
        <div className="twins">
          {[25, 20, 15, 10, 5, 2.5, 1.25, 0.5, 0.25].map((n) => (
            <label key={n}>
              <input
                type="checkbox"
                checked={g.plates.includes(n)}
                onChange={(e) =>
                  change({ plates: e.target.checked ? [...g.plates, n] : g.plates.filter((x) => x !== n) })
                }
              />{' '}
              {n}
            </label>
          ))}
        </div>
        <h3>Оборудование для замен</h3>
        <small>Оставь пустым, если доступно всё.</small>
        <div className="twins">
          {[...new Set(database.map((e) => e.equipment || 'other'))].map((n) => (
            <label key={n}>
              <input
                type="checkbox"
                checked={g.equipment.includes(n)}
                onChange={(e) =>
                  change({
                    equipment: e.target.checked ? [...g.equipment, n] : g.equipment.filter((x) => x !== n),
                  })
                }
              />{' '}
              {gear[n] || n}
            </label>
          ))}
        </div>
        <label>
          Исключить из замен
          <input
            placeholder="Становая, выпады"
            value={g.excluded}
            onChange={(e) => change({ excluded: e.target.value })}
          />
        </label>
      </details>
      <Button
        tone="primary"
        onClick={async () => {
          if (
            await update((x) =>
              Object.assign(x, {
                mode: t.mode,
                goal: t.goal,
                auto: t.auto,
                gyms: t.gyms,
                gym: i,
                start: t.start,
                cycle: t.cycle,
              }),
            )
          )
            msg('Настройки сохранены');
        }}
      >
        Сохранить настройки
      </Button>
      <small role="status">{notice}</small>
    </Card>
  );
}
export function TodayExtras({ navigate }: { navigate: (s: string) => void }) {
  const d = diary(),
    t = d.training || {},
    date = today(),
    p = d.plans.find((x) => x.id === d.active) || d.plans[0];
  const [open, set] = useState(false),
    [id, pick] = useState(''),
    [limit, time] = useState(0),
    [extra, add] = useState(''),
    [free, select] = useState(''),
    [mood, rate] = useState(t.check?.[date] || [3, 3, 3, 3, 3]),
    [busy, lock] = useState(false);
  const next = p && choose(p, date, d),
    day = p?.days.find((x) => x.id === id) || next || p?.days[0];
  const history = completed(d),
    week = history.filter((x) => x.date >= shift(date, -6)),
    prior = history.find((s) => s.plan === p?.id && (s.source || s.day) === day?.id);
  const cycle = phase(t, date);
  const muscle = new Map<string, number>();
  const priorBests = new Map<string, number>();
  const records = new Set<string>();
  for (const s of [...history].reverse())
    for (const e of s.ex) {
      const work = e.rows.filter((r) => r.done && (!r.kind || r.kind === 'work'));
      const best = Math.max(0, ...work.map((x) => Number(x.w) || 0)),
        last = priorBests.get(identity(e.name)) || 0;
      if (week.includes(s) && work.length) {
        const group = classify(e.name);
        muscle.set(group, (muscle.get(group) || 0) + work.length);
        if (!assisted(e.name) && last && best > last) records.add(e.name);
      }
      priorBests.set(identity(e.name), Math.max(best, last));
    }
  const source =
    id === 'free' || !p
      ? free
        ? [{ ...defaults(free), id: 'first' }]
        : []
      : [...(day?.ex || []), ...(p?.days.find((x) => x.id === extra)?.ex || [])];
  const ex = shorten(source, limit);
  async function launch() {
    if (!ex.length || busy) return;
    lock(true);
    const key = 'run-' + crypto.randomUUID(),
      pid = p?.id || 'solo',
      custom = id === 'free' || !p;
    const ok = await update((_, state) => {
      state.sessions[[date, pid, key].join('|')] = {
        date,
        plan: pid,
        day: key,
        source: custom ? 'free' : day?.id,
        name: custom ? 'Свободная тренировка' : day.name,
        finished: false,
        gym: gym(t).name,
        phase: cycle,
        ex: prepare(
          ex.map((e) => ({ ...e, id: crypto.randomUUID() })),
          custom ? '' : cycle,
        ),
      };
    });
    lock(false);
    if (ok) {
      selectWorkout(date, key, pid);
      localStorage.setItem('gym-focus-open', '1');
      set(false);
      navigate('workout');
    }
  }
  return (
    <Card className="suite">
      <div className="gym-section-title">
        <h2>
          {week.length} из {t.goal || 2} за 7 дней
        </h2>
        <small>{week.reduce((n, s) => n + minutes(s), 0)} мин</small>
      </div>
      <small>
        {gym(t).name} · {cycle || 'Обычная нагрузка'}
      </small>
      {day && (
        <p>
          {day.name} · {day.ex.length} упр. · ~{Math.ceil(day.ex.reduce((n, e) => n + estimate(e), 0) / 60)} мин
        </p>
      )}
      {prior && (
        <small>
          В прошлый раз · {prior.date} · {prior.ex.flatMap((e) => e.rows).filter((r) => r.done).length} подходов ·{' '}
          {minutes(prior)} мин
        </small>
      )}
      <Button icon="timer" onClick={() => set(true)}>
        Выбрать время или свободную тренировку
      </Button>
      <div className="twins">
        <Button onClick={() => navigate('coach')}>Помощник</Button>
        <Button onClick={() => navigate('recovery')}>Нагрузка</Button>
      </div>
      {muscle.size > 0 && (
        <details>
          <summary>Рабочие подходы за неделю · {records.size} рек.</summary>
          {[...muscle]
            .sort((a, b) => b[1] - a[1])
            .map(([group, n]) => (
              <div className="line" key={group}>
                <span>{group}</span>
                <progress value={n} max={Math.max(...muscle.values())} />
                <b>{n}</b>
              </div>
            ))}
          {[...records].map((n) => (
            <p key={n}>
              Рекорд · {n} · {priorBests.get(identity(n))} кг
            </p>
          ))}
        </details>
      )}
      <details>
        <summary>Самочувствие сегодня {t.check?.[date] ? '✓' : ''}</summary>
        {fields.map((f, i) => (
          <label key={i}>
            {f} · {mood[i]} из 5
            <input
              type="range"
              min="1"
              max="5"
              value={mood[i]}
              onChange={(e) => rate(mood.map((x, j) => (i === j ? +e.target.value : x)))}
            />
          </label>
        ))}
        <Button
          onClick={() =>
            update((x) => {
              (x.check ??= {})[date] = mood;
            })
          }
        >
          Записать самочувствие
        </Button>
      </details>
      {open &&
        createPortal(
          <Sheet title="Новая тренировка" onClose={() => set(false)}>
            <div className="suite">
              <label>
                День
                <select
                  value={id || day?.id || 'free'}
                  onChange={(e) => {
                    pick(e.target.value);
                    add('');
                  }}
                >
                  {p?.days.map((day) => (
                    <option key={day.id} value={day.id}>
                      {day.name}
                    </option>
                  ))}
                  <option value="free">Свободная тренировка</option>
                </select>
              </label>
              {id === 'free' || !p ? (
                <ExerciseSelect value={free} names={extras.map((x) => x[0])} onChange={select} />
              ) : (
                <label>
                  Объединить с другим днём
                  <select value={extra} onChange={(e) => add(e.target.value)}>
                    <option value="">Без объединения</option>
                    {p.days
                      .filter((x) => x.id !== day?.id)
                      .map((x) => (
                        <option key={x.id} value={x.id}>
                          {x.name}
                        </option>
                      ))}
                  </select>
                </label>
              )}
              <label>
                Время
                <select aria-label="Время" value={limit} onChange={(e) => time(+e.target.value)}>
                  {[0, 30, 45, 60].map((n) => (
                    <option key={n} value={n}>
                      {n ? n + ' мин' : 'Полная тренировка'}
                    </option>
                  ))}
                </select>
              </label>
              <strong>
                {ex.length} из {source.length} · ~{Math.ceil(ex.reduce((n, e) => n + estimate(e), 0) / 60)} мин
              </strong>
              {ex.map((e, i) => (
                <small key={i}>
                  {i + 1}. {e.name}
                </small>
              ))}
              <Button disabled={!ex.length || busy} tone="primary" onClick={launch}>
                Начать отдельную тренировку
              </Button>
            </div>
          </Sheet>,
          document.body,
        )}
    </Card>
  );
}
export function CalendarPlan({
  date,
  open,
}: {
  date: string;
  open: (date: string, plan: string, day: string) => void;
}) {
  const d = diary(),
    cfg = d.training || {},
    plan = d.plans.find((p) => p.id === d.active) || d.plans[0];
  const [day, set] = useState(''),
    [target, move] = useState(date),
    [when, clock] = useState('18:00');
  const entries = cfg.calendar?.[date] || [];
  const trash = Object.entries(cfg.trash || {});
  return (
    <Card className="suite">
      <h3>План на день</h3>
      {plan?.days
        .filter((x) => weekday(x) === new Date(date).getUTCDay())
        .map((x) => (
          <small key={x.id}>{x.name} · по расписанию</small>
        ))}
      {entries.map((item, i) => {
        const day = d.plans.find((p) => p.id === item.plan)?.days.find((x) => x.id === item.day);
        return (
          <div key={i}>
            <b>{day?.name || 'День удалён'}</b>
            {day && date <= today() && <Button onClick={() => open(date, item.plan, item.day)}>Открыть</Button>}
            <label>
              Время для календаря
              <input type="time" value={when} onChange={(e) => clock(e.target.value)} />
            </label>
            <Button disabled={!when} onClick={() => reminder(date, when, day?.name || 'Тренировка')}>
              В календарь · напомнить за 30 мин
            </Button>
            <Button
              onClick={() =>
                update((t) => {
                  t.calendar?.[date]?.splice(i, 1);
                })
              }
            >
              Снять с плана
            </Button>
            <label>
              Перенести на
              <input type="date" value={target} onChange={(e) => move(e.target.value)} />
            </label>
            <Button
              disabled={!target || target === date}
              onClick={() =>
                update((t) => {
                  if (t.calendar) {
                    t.calendar[date].splice(i, 1);
                    (t.calendar[target] ??= []).push(item);
                  }
                })
              }
            >
              Перенести
            </Button>
          </div>
        );
      })}
      {plan && (
        <div className="twins">
          <select aria-label="Запланировать день" value={day} onChange={(e) => set(e.target.value)}>
            <option value="">Выбери день</option>
            {plan.days.map((x) => (
              <option value={x.id} key={x.id}>
                {x.name}
              </option>
            ))}
          </select>
          <Button
            disabled={!day || entries.some((x) => x.plan === plan.id && x.day === day)}
            onClick={() =>
              update((t) => {
                ((t.calendar ??= {})[date] ??= []).push({ plan: plan.id, day });
              })
            }
          >
            Запланировать
          </Button>
        </div>
      )}
      {trash.length > 0 && (
        <details>
          <summary>Корзина · {trash.length}</summary>
          {trash.map(([k, s]) => (
            <Button
              key={k}
              onClick={() =>
                update((t, d) => {
                  const day = d.sessions[k] ? 'run-' + crypto.randomUUID() : s.day;
                  d.sessions[[s.date, s.plan, day].join('|')] = { ...s, day };
                  delete t.trash![k];
                })
              }
            >
              Вернуть · {s.date} · {s.name}
            </Button>
          ))}
        </details>
      )}
    </Card>
  );
}
export function Trash({ id }: { id: string }) {
  return (
    <Button
      tone="quiet"
      onClick={async () => {
        if (await ask('Перенести тренировку в корзину?', 'Перенести'))
          await update((t, d) => {
            if (!d.sessions[id] || t.trash?.[id]) throw Error();
            (t.trash ??= {})[id] = d.sessions[id];
            delete d.sessions[id];
          });
      }}
    >
      В корзину
    </Button>
  );
}
