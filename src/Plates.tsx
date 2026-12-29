import { useState } from 'react';
import { gym, settings } from './training';
export default function Plates({ initial, onClose }: { initial: number; onClose: () => void }) {
  const [target, setTarget] = useState(String(initial || 60)),
    [bar, setBar] = useState(String(gym(settings()).bar)),
    [available, setAvailable] = useState(gym(settings()).plates);
  const sizes = [25, 20, 15, 10, 5, 2.5, 1.25, 0.5, 0.25];
  const t = Number(target),
    b = Number(bar),
    valid = target.trim() !== '' && Number.isFinite(t) && t >= b && t <= 1000;
  let remaining = valid ? Math.floor((t - b) * 2 + 1e-8) : 0;
  const counts = available
    .slice()
    .sort((a, b) => b - a)
    .map((kg) => {
      const units = kg * 4;
      const count = Math.floor(remaining / units);
      remaining -= count * units;
      return { kg, count };
    })
    .filter((x) => x.count);
  const actual = b + counts.reduce((n, x) => n + 2 * x.kg * x.count, 0);
  return (
    <div className="suite">
      <section className="card">
        <h2>Калькулятор блинов</h2>
        <label>
          Общий вес, кг
          <input
            type="number"
            min={b}
            max="1000"
            step="0.5"
            value={target}
            onChange={(e) => setTarget(e.target.value)}
          />
        </label>
        <label>
          Вес грифа
          <select value={bar} onChange={(e) => setBar(e.target.value)}>
            {[5, 10, 15, 20, 25].map((n) => (
              <option key={n} value={n}>
                {n} кг
              </option>
            ))}
          </select>
        </label>
        <p>Доступные номиналы блинов</p>
        <div className="row" style={{ flexWrap: 'wrap' }}>
          {sizes.map((n) => (
            <label key={n}>
              <input
                type="checkbox"
                checked={available.includes(n)}
                onChange={(e) => setAvailable((a) => (e.target.checked ? [...a, n] : a.filter((x) => x !== n)))}
              />
              {n} кг
            </label>
          ))}
        </div>
        {valid ? (
          <>
            <h3>На каждую сторону</h3>
            <div className="row" style={{ flexWrap: 'wrap' }}>
              {counts.map((x) => (
                <div className="card" key={x.kg}>
                  <b>{x.kg} кг</b>
                  <small> × {x.count}</small>
                </div>
              ))}
            </div>
            {!counts.length && <p>Без блинов</p>}
            <p>
              Итоговый вес: <b>{actual} кг</b>
            </p>
            {Math.abs(actual - t) > 0.001 && (
              <p>
                Точный вес не набирается выбранными номиналами по этому расчёту. Разница: {(t - actual).toFixed(2)}{' '}
                кг.
              </p>
            )}
          </>
        ) : (
          <p>Укажи вес от веса грифа до 1000 кг.</p>
        )}
        <small>Расчёт симметричный, без учёта замков. Количество блинов каждого номинала не ограничено.</small>
        <button className="primary wide" onClick={onClose}>
          Закрыть
        </button>
      </section>
    </div>
  );
}
