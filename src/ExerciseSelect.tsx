import { Icon } from './design/icons';
import { exerciseMedia } from './exercise-media';
import { matchesExercise, lookup, equipmentOf, displayName, catalogNames } from './exerciseDatabase';
import { useState, useEffect, useMemo } from 'react';
import { createPortal } from 'react-dom';
import ExerciseArt from './ExerciseArt';
import { muscleInfo } from './exerciseCatalog';
export function Eye() {
  return <Icon name="eye" />;
}
export function Preview({ name }: { name: string }) {
  const m = muscleInfo(name);
  return (
    <div>
      <p>
        Основная группа: {m.primary}
        {m.secondary.length ? ' · Дополнительно: ' + m.secondary.join(', ') : ''}
      </p>
      <ExerciseArt name={name} />
      <p>
        <a
          href={'https://www.youtube.com/results?search_query=' + encodeURIComponent(name + ' техника выполнения')}
          target="_blank"
          rel="noopener noreferrer"
        >
          Видео техники ↗
        </a>
      </p>
    </div>
  );
}
export function ExerciseRow({ name, caption }: { name: string; caption?: string }) {
  return (
    <details style={{ margin: '8px 0' }}>
      <summary
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 8,
          listStyle: 'none',
          minHeight: 44,
          cursor: 'pointer',
        }}
      >
        <span>{caption || name}</span>
        <Eye />
      </summary>
      <Preview name={name} />
    </details>
  );
}

function stored(key: string): string[] {
  try {
    const x = JSON.parse(localStorage.getItem(key) || '[]');
    return Array.isArray(x) ? x.filter((n) => typeof n === 'string').map(displayName) : [];
  } catch {
    return [];
  }
}
export default function ExerciseSelect({
  names,
  value,
  onChange,
  initialGroup,
  onAddMany,
}: {
  names: string[];
  value: string;
  onChange: (n: string) => void;
  initialGroup?: string;
  onAddMany?: (n: string[]) => void;
}) {
  const [open, setOpen] = useState(false),
    [query, setQuery] = useState(''),
    [preview, setPreview] = useState(''),
    [group, setGroup] = useState('Все'),
    [equipment, setEquipment] = useState('Все'),
    [mode, setMode] = useState('all'),
    [limit, setLimit] = useState(40),
    [chosen, setChosen] = useState<string[]>([]),
    [recent, setRecent] = useState<string[]>([]),
    [fav, setFav] = useState<string[]>([]);
  const unique = useMemo(
    () => catalogNames(names).filter((n) => !value || n !== displayName(value) || names.includes(value)),
    [names, value],
  );
  const groups = [...new Set(unique.map((n) => muscleInfo(n).primary))].sort((a, b) => a.localeCompare(b, 'ru'));
  const equipments = [...new Set(unique.map(equipmentOf))].sort((a, b) => a.localeCompare(b, 'ru'));
  const filtered = useMemo(
    () =>
      unique
        .filter(
          (n) =>
            matchesExercise(n, query) &&
            (group === 'Все' || muscleInfo(n).primary === group) &&
            (equipment === 'Все' || equipmentOf(n) === equipment) &&
            (mode === 'all' || (mode === 'recent' ? recent : fav).includes(n)),
        )
        .sort((a, b) => (mode === 'recent' ? recent.indexOf(a) - recent.indexOf(b) : a.localeCompare(b, 'ru'))),
    [unique, query, group, equipment, mode, recent, fav],
  );
  useEffect(() => {
    if (!open) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const escape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('keydown', escape);
    return () => {
      document.body.style.overflow = previous;
      document.removeEventListener('keydown', escape);
    };
  }, [open]);
  function remember(ns: string[]) {
    try {
      localStorage.setItem('gym-exercise-recent', JSON.stringify([...new Set([...ns, ...recent])].slice(0, 60)));
    } catch {}
  }
  function select(n: string) {
    remember([n]);
    onChange(n);
    setOpen(false);
  }
  function toggleFav(n: string) {
    const next = fav.includes(n) ? fav.filter((x) => x !== n) : [...fav, n];
    try {
      localStorage.setItem('gym-library-favorites', JSON.stringify(next));
      setFav(next);
    } catch {}
  }
  const active = (v: boolean) => (v ? 'primary' : '');
  return (
    <div>
      <span>Упражнение</span>
      <button
        type="button"
        className="wide"
        aria-expanded={open}
        onClick={() => {
          setQuery('');
          setPreview('');
          setGroup(
            initialGroup ||
              (value && groups.includes(muscleInfo(value).primary) ? muscleInfo(value).primary : 'Все'),
          );
          setEquipment('Все');
          setMode('all');
          setLimit(40);
          setChosen([]);
          setRecent(stored('gym-exercise-recent'));
          setFav(stored('gym-library-favorites'));
          setOpen(true);
        }}
      >
        {value || 'Выбрать упражнение'} ▾
      </button>
      {open &&
        createPortal(
          <div className="exercise-browser" role="dialog" aria-modal="true" aria-label="Выбор упражнения">
            <header className="exercise-browser-head">
              <div className="row">
                <h2>Выбор упражнения</h2>
                <button type="button" aria-label="Закрыть" onClick={() => setOpen(false)}>
                  ×
                </button>
              </div>
              <input
                aria-label="Поиск упражнения"
                placeholder="Поиск по названию"
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setLimit(40);
                }}
              />
              <div className="exercise-chips">
                {[
                  ['all', 'Все'],
                  ['recent', 'Недавние'],
                  ['fav', 'Избранные'],
                ].map(([id, label]) => (
                  <button
                    type="button"
                    key={id}
                    className={active(mode === id)}
                    onClick={() => {
                      setMode(id);
                      setLimit(40);
                    }}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </header>
            <main className="exercise-browser-scroll">
              <p>Группа мышц</p>
              <div className="exercise-muscle-grid">
                {['Все', ...groups].map((g) => (
                  <button
                    type="button"
                    key={g}
                    className={active(group === g)}
                    onClick={() => {
                      setGroup(g);
                      setLimit(40);
                      setPreview('');
                    }}
                  >
                    {g}
                  </button>
                ))}
              </div>
              <p>Оборудование</p>
              <div className="exercise-chips">
                {['Все', ...equipments].map((g) => (
                  <button
                    type="button"
                    key={g}
                    className={active(equipment === g)}
                    onClick={() => {
                      setEquipment(g);
                      setLimit(40);
                    }}
                  >
                    {g}
                  </button>
                ))}
              </div>
              <p>Найдено: {filtered.length}</p>
              {filtered.slice(0, limit).map((n) => {
                const x = lookup(n);
                return (
                  <div key={n} className="exercise-result">
                    <div className="exercise-result-row">
                      {onAddMany && (
                        <input
                          type="checkbox"
                          aria-label={'Выбрать ' + n}
                          checked={chosen.includes(n)}
                          onChange={(e) =>
                            setChosen((old) => (e.target.checked ? [...old, n] : old.filter((v) => v !== n)))
                          }
                        />
                      )}
                      <button
                        type="button"
                        className="exercise-result-name"
                        onClick={() =>
                          onAddMany
                            ? setChosen((old) => (old.includes(n) ? old.filter((v) => v !== n) : [...old, n]))
                            : select(n)
                        }
                      >
                        {x?.images[0] && (
                          <img
                            loading="lazy"
                            src={exerciseMedia(x.images[0])}
                            alt=""
                            onError={(e) => {
                              e.currentTarget.style.visibility = 'hidden';
                            }}
                          />
                        )}
                        <span>
                          {n}
                          <small>
                            {muscleInfo(n).primary} · {equipmentOf(n)}
                          </small>
                        </span>
                      </button>
                      <button
                        type="button"
                        aria-label={'Избранное ' + n}
                        aria-pressed={fav.includes(n)}
                        onClick={() => toggleFav(n)}
                      >
                        {fav.includes(n) ? '★' : '☆'}
                      </button>
                      <button
                        type="button"
                        aria-label={'Посмотреть ' + n}
                        aria-expanded={preview === n}
                        onClick={() => setPreview((v) => (v === n ? '' : n))}
                      >
                        <Eye />
                      </button>
                    </div>
                    {preview === n && <Preview name={n} />}
                  </div>
                );
              })}
              {filtered.length > limit && (
                <button type="button" className="wide" onClick={() => setLimit((n) => n + 40)}>
                  Показать ещё
                </button>
              )}
              {!filtered.length && <p>Ничего не найдено. Измени фильтры.</p>}
            </main>
            {onAddMany && (
              <footer className="exercise-browser-foot">
                <button
                  type="button"
                  className="primary wide"
                  disabled={!chosen.length}
                  onClick={() => {
                    remember(chosen);
                    onAddMany(chosen);
                    setOpen(false);
                  }}
                >
                  Добавить выбранные ({chosen.length})
                </button>
              </footer>
            )}
          </div>,
          document.body,
        )}
      {value && <ExerciseRow key={value} name={value} caption="Посмотреть выбранное упражнение" />}
    </div>
  );
}
