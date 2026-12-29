import { CoachInsights } from './Insights';
import { settings, advice, update, type Session } from './training';
import { ProgressBar } from './design/components';
import { ScreenHeading } from './design/screens';
import { readDiaryRaw } from './diary-store.js';
import { useState } from 'react';
import { read, suggest, volume, type Exercise } from './engine';
export default function Coach() {
  const [goal, setGoal] = useState(() => settings().goal || 2);
  let s;
  try {
    s = read(readDiaryRaw());
  } catch {
    return <p>История недоступна</p>;
  }
  const today = new Date().toLocaleDateString('sv-SE'),
    days = (d: string) => (Date.parse(today) - Date.parse(d)) / 86400000;
  const sessions = Object.values(s?.sessions || {})
    .filter((x) => x.finished && days(x.date) >= 0)
    .sort((a, b) => b.date.localeCompare(a.date));
  const recent = sessions.filter((x) => days(x.date) < 7),
    previous = sessions.filter((x) => days(x.date) >= 7 && days(x.date) < 14);
  const latest = new Map<string, Exercise>();
  for (const session of sessions) for (const e of session.ex) if (!latest.has(e.name)) latest.set(e.name, e);
  const suggestions = [...latest.values()].flatMap((e) => {
    const r = advice(e as Session['ex'][number], settings());
    return r ? [{ name: e.name, ...r }] : [];
  });
  const v = recent.reduce((n, x) => n + volume(x), 0),
    p = previous.reduce((n, x) => n + volume(x), 0);
  return (
    <section>
      <ScreenHeading title="Помощник" />
      <div className="card">
        <h2>Регулярность</h2>
        <label>
          Цель тренировок за 7 дней
          <select
            value={goal}
            onChange={(e) => {
              const n = Number(e.target.value);
              setGoal(n);
              void update((t) => {
                t.goal = n;
              });
            }}
          >
            {[1, 2, 3, 4, 5, 6, 7].map((n) => (
              <option key={n}>{n}</option>
            ))}
          </select>
        </label>
        <p>
          {recent.length} / {goal} завершено
        </p>
        <ProgressBar max={goal} value={Math.min(goal, recent.length)} label="Недельная цель" />
        <p>{recent.length >= goal ? 'Цель достигнута' : 'До цели: ' + (goal - recent.length)}</p>
      </div>
      <CoachInsights />
      <div className="card">
        <h2>Динамика нагрузки</h2>
        <p>Последние 7 дней: {Math.round(v)} кг</p>
        <p>Предыдущие 7 дней: {Math.round(p)} кг</p>
        <p>{p > 0 ? 'Изменение: ' + Math.round((v / p - 1) * 100) + '%' : 'Недостаточно данных для сравнения'}</p>
        <small>Тоннаж не измеряет восстановление и зависит от состава упражнений.</small>
      </div>
      {settings().auto !== false && (
        <div className="card">
          <h2>Рабочие веса</h2>
          {suggestions.length === 0 && <p>Заверши тренировку с заполненными весами и повторениями.</p>}
          {suggestions.map((x) => (
            <div key={x.name} style={{ padding: '12px 0', borderBottom: '1px solid var(--line)' }}>
              <b>{x.name}</b>
              <p>
                {x.increase ? 'Можно рассмотреть увеличение до' : 'Сохрани текущий вес:'} {x.weight} кг
              </p>
            </div>
          ))}
          <small>
            Повышай вес только при уверенной технике и достаточном запасе повторений. Шаг веса условный.
          </small>
        </div>
      )}
    </section>
  );
}
