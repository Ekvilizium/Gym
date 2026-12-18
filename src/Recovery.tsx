import { Breakdown } from './Insights';
import { diary } from './training';
import { ProgressBar } from './design/components';
import { ScreenHeading } from './design/screens';
import { diaryDirectory } from './web-paths';
import { Skeleton } from './design/components';
import { lazy, Suspense } from 'react';
const MuscleModel = lazy(() => import('./MuscleModel'));
import { useState } from 'react';
import { loadState } from './storage';
import { classify, muscleInfo } from './exerciseCatalog';
const groups = ['Грудь', 'Спина', 'Плечи', 'Бицепс', 'Трицепс', 'Пресс', 'Ноги', 'Ягодицы', 'Икры', 'Предплечья', 'Шея', 'Другие'];
export default function Recovery() {
  const [view, setView] = useState('Факт');
  const [period, setPeriod] = useState(7),
    [group, setGroup] = useState(''),
    [angle, setAngle] = useState(0);
  const state = loadState();
  const today = new Date().toLocaleDateString('sv-SE');
  const age = (d: string) => (Date.parse(today) - Date.parse(d)) / 86400000;
  const data = groups.map((name) => ({
    name,
    sets: 0,
    secondary: 0,
    previous: 0,
    last: '',
    exercises: new Set<string>(),
  }));
  for (const s of Object.values(state?.sessions || {})) {
    if (!s.finished || s.date > today) continue;
    for (const e of s.ex) {
      const n = e.rows.filter((r) => r.done && (!r.kind || r.kind === 'work' || r.kind === 'drop')).length;
      if (!n) continue;
      const g = data.find((g) => g.name === classify(e.name)) || data[data.length - 1];
      if (s.date > g.last) g.last = s.date;
      const a = age(s.date);
      if (a >= 0 && a < period) {
        g.sets += n;
        g.exercises.add(e.name);
        for (const name of muscleInfo(e.name).secondary) {
          const secondary = data.find((v) => v.name === name);
          if (secondary) secondary.secondary += n;
        }
      } else if (a >= period && a < period * 2) g.previous += n;
    }
  }
  const max = Math.max(1, ...data.map((g) => g.sets));
  const d = diary(),
    plan = d.plans.find((p) => p.id === d.active),
    total = data.reduce((n, g) => n + g.sets, 0);
  const counts = Object.fromEntries(
    data.map((g) => [
      g.name,
      view === 'План'
        ? plan?.days
            .flatMap((day) => day.ex)
            .filter((e) => classify(e.name) === g.name)
            .reduce((n, e) => n + e.sets, 0) || 0
        : view === 'Последняя нагрузка'
          ? g.last
            ? Math.max(0, period - age(g.last))
            : 0
          : view === 'Распределение'
            ? Math.round((g.sets * 100) / (total || 1))
            : view === 'Рост'
              ? Math.max(0, g.sets - g.previous)
              : view === 'Косвенная'
                ? g.secondary
                : g.sets,
    ]),
  );
  const ranked = [...data].sort((a, b) => b.sets - a.sets || b.secondary - a.secondary);
  return (
    <section>
      <ScreenHeading title="Анатомия нагрузки" />
      <label>
        Период
        <select value={period} onChange={(e) => setPeriod(Number(e.target.value))}>
          {(
            [
              [1, 'Сегодня'],
              [7, 'Неделя'],
              [30, 'Месяц'],
              [90, '3 месяца'],
              [180, 'Полгода'],
              [365, 'Год'],
              [730, '2 года'],
              [1095, '3 года'],
            ] as const
          ).map(([n, label]) => (
            <option key={n} value={n}>
              {label}
            </option>
          ))}
        </select>
      </label>
      <div className="grid">
        <div className="metric">
          <small>Рабочих и дроп-подходов</small>
          <b>{data.reduce((n, g) => n + g.sets, 0)}</b>
        </div>
        <div className="metric">
          <small>Групп с нагрузкой</small>
          <b>{data.filter((g) => g.name !== 'Другие' && g.sets > 0).length} / {groups.length-1}</b>
        </div>
      </div>
      <div className="card">
        <label>
          Режим карты
          <select value={view} onChange={(e) => setView(e.target.value)}>
            {['Факт', 'План', 'Последняя нагрузка', 'Распределение', 'Рост', 'Косвенная'].map((x) => (
              <option key={x}>{x}</option>
            ))}
          </select>
        </label>
        <small>
          {view === 'План'
            ? 'Подходы за один проход программы'
            : view === 'Последняя нагрузка'
              ? 'Чем ярче, тем недавнее нагрузка'
              : view === 'Рост'
                ? 'Прирост рабочих и дроп-подходов к предыдущему периоду'
                : 'Нагрузка за выбранный период'}
        </small>
        <Breakdown period={period} />
        <Suspense fallback={<Skeleton label="Загрузка 3D-модели" />}>
          <MuscleModel counts={counts} group={group} onSelect={setGroup} angle={angle} />
        </Suspense>
        <div className="row">
          <button onClick={() => setAngle(0)}>Спереди</button>
          <button onClick={() => setAngle(180)}>Сзади</button>
          <button onClick={() => setGroup('')}>Все мышцы</button>
        </div>
        <p>Ярче подсвечены мышцы, на которые пришлось больше основных подходов.</p>
        {group && (
          <p>
            <b>{group}</b>: {counts[group] || 0} основных подходов
          </p>
        )}
        <small>
          Нажми на мышцу или группу в списке.{' '}
          <a href={new URL('models/ATTRIBUTION.md', diaryDirectory()).href}>Авторство и лицензия 3D</a>
        </small>
      </div>
      <h2>Нагрузка по группам</h2>
      {ranked
        .filter((g) => g.name !== 'Другие' || g.last)
        .map((g) => (
          <article className="card" key={g.name}>
            <div className="row" style={{ justifyContent: 'space-between' }}>
              <button
                className={group === g.name ? 'primary' : ''}
                onClick={() => setGroup(group === g.name ? '' : g.name)}
              >
                {g.name} · {counts[g.name]}
                {view === 'Распределение' ? '%' : ''}
              </button>
              <b>{g.sets} подх.</b>
            </div>
            <ProgressBar value={g.sets} max={max} label={g.name + ' · основные подходы'} />
            <p>
              {g.last
                ? age(g.last) === 0
                  ? 'Нагрузка сегодня'
                  : age(g.last) + ' дн. с последней нагрузки'
                : 'Нет записей'}
            </p>
            <p>Дополнительная нагрузка: {g.secondary} подх.</p>
            <small>
              Предыдущий период: {g.previous} подх. · Изменение: {g.sets - g.previous > 0 ? '+' : ''}
              {g.sets - g.previous}
            </small>
            {g.exercises.size > 0 && (
              <details>
                <summary>Упражнения за период</summary>
                {[...g.exercises].map((e) => (
                  <p key={e}>{e}</p>
                ))}
              </details>
            )}
          </article>
        ))}
      <p className="muted">
        Учитываются завершённые тренировки и выполненные рабочие и дроп-подходы. Основная и дополнительная нагрузка
        показаны отдельно по единому каталогу; дополнительные подходы не суммируются с основными. Неизвестные
        упражнения относятся к группе «Другие». Отсутствие записи не означает, что мышца восстановилась.
      </p>
    </section>
  );
}
