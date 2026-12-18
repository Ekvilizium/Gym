import { useState } from 'react';
import { classify } from './exerciseCatalog';
import { today } from './workout-context';
import { advice, completed, diary, identity, minutes, shift, work, type Row, type Session } from './training';
import { Card, Chart } from './design/components';
import { assisted, volume } from './engine';
import { modeOf } from './exerciseMode';
const round = (n: number) => Math.round(n * 10) / 10;
const avg = (values: number[]) => (values.length ? round(values.reduce((n, v) => n + v, 0) / values.length) : 0);
export function totals(sessions: Session[]) {
  const all = sessions.flatMap((s) => s.ex.flatMap((e) => e.rows));
  const done = all.filter((r) => r.done);
  const times = sessions.map(minutes).filter(Boolean);
  const rests = sessions.flatMap((s) => {
    const stamps = s.ex
      .flatMap((e) => e.rows.filter((r) => r.done && r.logged).map((r) => r.logged!))
      .sort((a, b) => a - b);
    return stamps.slice(1).map((n, i) => (n - stamps[i]) / 1000);
  });
  return {
    Тренировки: sessions.length,
    'В зале, мин': times.reduce((a, b) => a + b, 0),
    'В среднем, мин': avg(times),
    'Между записями, с': avg(rests),
    'Тоннаж, кг': round(sessions.reduce((n, s) => n + volume(s), 0)),
    Подходы: done.length,
    Повторы: done.reduce((n, r) => n + Number(r.r || 0), 0),
    'Выполнение, %': all.length ? round((100 * done.length) / all.length) : 0,
    'На время, мин': round(done.reduce((n, r) => n + (r.seconds || 0), 0) / 60),
    'Дистанция, км': round(done.reduce((n, r) => n + (r.distance || 0), 0)),
  };
}
function detail(r: Row) {
  const km = r.distance || 0,
    sec = r.seconds || 0;
  return [
    sec + ' с',
    km ? km + ' км' : '',
    km && sec ? round((km * 3600) / sec) + ' км/ч' : '',
    km && sec ? round(sec / 60 / km) + ' мин/км' : '',
    r.pulse ? r.pulse + ' уд/мин' : '',
    r.incline !== undefined ? 'наклон ' + r.incline + '%' : '',
    r.resistance !== undefined ? 'сопр. ' + r.resistance : '',
  ]
    .filter(Boolean)
    .join(' · ');
}
export function Insights() {
  const d = diary(),
    history = completed(d);
  const [start, from] = useState(shift(today(), -29)),
    [end, to] = useState(today()),
    [group, filter] = useState(''),
    [plan, pick] = useState(''),
    [exercise, select] = useState('');
  const groups = [...new Set(history.flatMap((s) => s.ex.map((e) => classify(e.name))))];
  const list = history
    .filter((s) => !plan || s.plan === plan)
    .map((s) => ({ ...s, ex: s.ex.filter((e) => !group || classify(e.name) === group) }))
    .filter((s) => s.ex.length);
  const names = [...new Set(list.flatMap((s) => s.ex.map((x) => x.name)))];
  const data = list
    .map((s) => ({ ...s, ex: s.ex.filter((e) => !exercise || identity(e.name) === identity(exercise)) }))
    .filter((s) => s.ex.length);
  const valid = start && end && start <= end && end <= today();
  const prior = valid ? shift(start, -1 - (Date.parse(end) - Date.parse(start)) / 86400000) : '';
  const current = data.filter((s) => s.date >= start && s.date <= end);
  const a = totals(current),
    b = totals(data.filter((s) => s.date >= prior && s.date < start));
  const entries = current.flatMap((s) => s.ex.map((e) => ({ date: s.date, e, rows: e.rows.filter(work) })));
  const body = entries.filter(({ e, rows }) => modeOf(e) === 'body' || rows.some((r) => +r.w === 0 && +r.r > 0));
  const timed = entries.filter((x) => x.rows.some((r) => r.seconds));
  return (
    <Card className="suite">
      <details>
        <summary>Сравнить периоды</summary>
        <div className="twins">
          <label>
            С<input type="date" max={end} value={start} onChange={(e) => from(e.target.value)} />
          </label>
          <label>
            По
            <input type="date" max={today()} value={end} onChange={(e) => to(e.target.value)} />
          </label>
        </div>
        <label>
          Программа
          <select
            value={plan}
            onChange={(e) => {
              pick(e.target.value);
              select('');
            }}
          >
            <option value="">Все</option>
            {d.plans.map((x) => (
              <option value={x.id} key={x.id}>
                {x.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Группа мышц
          <select
            value={group}
            onChange={(e) => {
              filter(e.target.value);
              select('');
            }}
          >
            <option value="">Все</option>
            {groups.map((x) => (
              <option key={x}>{x}</option>
            ))}
          </select>
        </label>
        <label>
          Фильтр упражнения
          <select value={exercise} onChange={(e) => select(e.target.value)}>
            <option value="">Все</option>
            {names.map((x) => (
              <option key={x}>{x}</option>
            ))}
          </select>
        </label>
        {valid ? (
          <>
            <small>
              Слева {prior} — {shift(start, -1)}. Справа выбранный период. Время учитывается за целую тренировку.
            </small>
            {Object.entries(a).map(([key, v]) => (
              <div className="line" key={key}>
                <span>{key}</span>
                <strong>
                  {b[key as keyof typeof b]} → {v}
                </strong>
              </div>
            ))}
          </>
        ) : (
          <p>Проверь даты периода.</p>
        )}
      </details>
      <small>
        {start} — {end} · {exercise || group || 'Все упражнения'}
      </small>
      <details>
        <summary>Кардио и время · {timed.length}</summary>
        {timed.length === 0 && <p>За этот период нет подходов на время.</p>}
        {timed.map(({ date, e, rows }, i) => (
          <div key={i}>
            <b>
              {date} · {e.name}
            </b>
            {rows.map((r, j) => (
              <p key={j}>{detail(r)}</p>
            ))}
          </div>
        ))}
      </details>
      <details>
        <summary>Собственный вес · {body.length}</summary>
        {body.length === 0 && <p>За этот период нет подходов с собственным весом.</p>}
        {body.map(({ date, e, rows }, i) => (
          <p key={i}>
            {date} · {e.name} · {rows.map((r) => r.r + (+r.w ? ' (+' + r.w + ' кг)' : '')).join(' / ')} · всего{' '}
            {rows.reduce((n, r) => n + Number(r.r), 0)}
          </p>
        ))}
      </details>
      <details>
        <summary>Лучшие повторы по весу</summary>
        {[...new Set(entries.map((x) => x.e.name))].map((name) => {
          const rows = entries
            .filter((x) => x.e.name === name)
            .flatMap((x) => x.rows)
            .filter((r) => +r.r > 0);
          if (!rows.length) return null;
          return (
            <p key={name}>
              <b>{name}</b> · в среднем {avg(rows.map((r) => +r.w))} кг
              <br />
              {[...new Set(rows.map((r) => +r.w))]
                .sort((a, b) => a - b)
                .map(
                  (w) =>
                    (w ? w + ' кг' : 'Свой вес') +
                    ' × ' +
                    Math.max(...rows.filter((r) => +r.w === w).map((r) => +r.r)),
                )
                .join(' · ')}
            </p>
          );
        })}
      </details>
    </Card>
  );
}
export function CoachInsights() {
  const d = diary(),
    t = d.training || {},
    history = completed(d),
    plan = d.plans.find((p) => p.id === d.active);
  const exercises = [...new Map(plan?.days.flatMap((day) => day.ex.map((e) => [identity(e.name), e]))).values()];
  const planned = Object.entries(t.calendar || {})
    .filter(([date]) => date < today() && date >= shift(today(), -29))
    .flatMap(([date, items]) =>
      items.filter(
        (i) => !history.some((s) => s.date === date && s.plan === i.plan && (s.source || s.day) === i.day),
      ),
    );
  return (
    <Card className="suite">
      <h2>Что проверить</h2>
      <small>Пропущено записей календаря за 30 дней · {planned.length}</small>
      {exercises.map((e) => {
        const recent = history.flatMap((s) =>
          s.ex.filter((x) => identity(x.name) === identity(e.name)).map((x) => ({ x, date: s.date })),
        );
        const last = recent[0];
        if (!last || last.date < shift(today(), -20))
          return (
            <p key={e.name}>
              {e.name} · {last ? 'последний раз ' + last.date : 'пока нет записей'}
            </p>
          );
        const scores = (assisted(e.name) ? [] : recent)
          .map(({ x }) =>
            x.rows
              .filter(work)
              .filter((r) => +r.r > 0)
              .map((r) => (+r.w || 1) * (1 + +r.r / 30)),
          )
          .filter((xs) => xs.length)
          .slice(0, 5)
          .map((xs) => Math.max(...xs));
        const change = scores.length >= 4 ? scores[0] / scores.at(-1)! : null;
        const missed = recent.slice(0, 4).filter((x) => !x.x.rows.some(work)).length;
        const next = advice(last.x, t, e);
        const notice =
          missed >= 2
            ? 'Часто пропускается'
            : change && change < 0.95
              ? 'Результат снизился'
              : change && Math.max(...scores) / Math.min(...scores) < 1.02
                ? 'Плато · проверь повторы и отдых'
                : next?.increase
                  ? 'Можно попробовать ' + next.weight + ' кг'
                  : '';
        return notice ? (
          <p key={e.name}>
            <b>{e.name}</b> · {notice}
          </p>
        ) : null;
      })}
      <details>
        <summary>Энергия и тренировки</summary>
        {[1, 2, 3, 4, 5].map((i) => {
          const subset = history.filter((s) => t.check?.[s.date]?.[1] === i);
          return (
            <p key={i}>
              {i}/5 · {subset.length} трен. · {subset.length ? avg(subset.map(volume)) + ' кг в среднем' : '—'}
            </p>
          );
        })}
        <small>Зависит от состава упражнений. Это наблюдение, а не оценка здоровья.</small>
      </details>
    </Card>
  );
}
export function Breakdown({ period }: { period: number }) {
  const bucket: Record<string, number> = {};
  for (const s of completed(diary()).filter((x) => x.date >= shift(today(), 1 - period)))
    for (const e of s.ex) {
      const name = e.name.toLowerCase();
      const group = classify(e.name);
      const part =
        group === 'Плечи'
          ? /задн|обратн|rear/.test(name)
            ? 'Задняя дельта'
            : /сторон|lateral/.test(name)
              ? 'Средняя дельта'
              : /жим|перед|front/.test(name)
                ? 'Передняя дельта'
                : group
          : group === 'Ноги'
            ? /сгибание ног|румын|leg curl/.test(name)
              ? 'Задняя поверхность бедра'
              : /присед|разгибание ног|жим ног|squat/.test(name)
                ? 'Квадрицепсы'
                : group
            : group;
      bucket[part] = (bucket[part] || 0) + e.rows.filter(work).length;
    }
  return (
    <details className="suite">
      <summary>Детализация по упражнениям</summary>
      <small>Ориентировочная классификация по названию · рабочие подходы</small>
      {Object.entries(bucket).map(([k, v]) => (
        <div className="line" key={k}>
          {k}
          <b>{v}</b>
        </div>
      ))}
    </details>
  );
}
