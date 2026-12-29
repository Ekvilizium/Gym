import { useState } from 'react';
import { readDiaryRaw } from './diary-store.js';
import PersonalExercise from './PersonalExercise';
import {
  matchesExercise,
  lookup,
  displayName,
  catalogNames,
  equipmentOf,
  personalNames,
} from './exerciseDatabase';
import ExerciseArt from './ExerciseArt';
import { extras, classify, muscleInfo } from './exerciseCatalog';
import { Button, Card, Sheet, Tabs } from './design/components';
import { Destination, EmptyState, ScreenHeading } from './design/screens';

type PlansSnapshot = { plans?: { days: { ex: { name: string }[] }[] }[] };
const views = [
  { id: 'all', label: 'Все упражнения' },
  { id: 'favorite', label: 'Избранные' },
  { id: 'personal', label: 'Мои' },
];

export default function Library() {
  const [query, setQuery] = useState('');
  const [creating, create] = useState(false),
    [gear, setGear] = useState('Все'),
    [photo, onlyPhoto] = useState(false);
  const [group, setGroup] = useState('Все');
  const [view, setView] = useState('all');
  const [limit, setLimit] = useState(60);
  const [selected, setSelected] = useState('');
  const [favorites, setFavorites] = useState<string[]>(() => {
    try {
      const values = JSON.parse(localStorage.getItem('gym-library-favorites') || '[]');
      return Array.isArray(values) ? values.filter((value) => typeof value === 'string').map(displayName) : [];
    } catch {
      return [];
    }
  });
  let data: PlansSnapshot;
  try {
    data = JSON.parse(readDiaryRaw() || '{}');
  } catch {
    return <EmptyState title="Не удалось открыть упражнения" />;
  }
  const names = catalogNames([
    ...extras.map((item) => item[0]),
    ...(data.plans ?? []).flatMap((plan) => plan.days.flatMap((day) => day.ex.map((exercise) => exercise.name))),
  ]);
  const groups = ['Все', ...new Set(names.map(classify))];
  const equipment = ['Все', ...new Set(names.map(equipmentOf))];
  const own = new Set(personalNames());
  const filtered = names
    .filter(
      (name) =>
        matchesExercise(name, query) &&
        (group === 'Все' || classify(name) === group) &&
        (gear === 'Все' || equipmentOf(name) === gear) &&
        (!photo || lookup(name)?.images.length) &&
        (view === 'all' || (view === 'personal' ? own.has(name) : favorites.includes(name))),
    )
    .sort((a, b) => a.localeCompare(b, 'ru'));
  function reset() {
    setView('all');
    setGroup('Все');
    setGear('Все');
    onlyPhoto(false);
    setQuery('');
    setLimit(60);
  }
  function toggle(name: string) {
    const next = favorites.includes(name) ? favorites.filter((item) => item !== name) : [...favorites, name];
    localStorage.setItem('gym-library-favorites', JSON.stringify(next));
    setFavorites(next);
  }
  return (
    <section>
      <ScreenHeading title="Упражнения" />
      <Button icon="plus" onClick={() => create(true)}>
        Добавить своё упражнение
      </Button>
      {creating && (
        <PersonalExercise
          initial={query}
          close={() => create(false)}
          created={(name) => {
            create(false);
            reset();
            setView('personal');
            setQuery(name);
          }}
        />
      )}
      <div className="gym-library-controls">
        <Tabs
          items={views}
          value={view}
          onChange={(value) => {
            setView(value);
            setLimit(60);
          }}
          label="Коллекция упражнений"
        />
        <label>
          Поиск упражнения
          <input
            type="search"
            placeholder="Название упражнения"
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setLimit(60);
            }}
          />
        </label>
        <div className="twins">
          <label>
            Группа мышц
            <select
              value={group}
              onChange={(event) => {
                setGroup(event.target.value);
                setLimit(60);
              }}
            >
              {groups.map((item) => (
                <option key={item} value={item}>
                  {item === 'Все' ? 'Все группы' : item}
                </option>
              ))}
            </select>
          </label>
          <label>
            Оборудование
            <select
              value={gear}
              onChange={(e) => {
                setGear(e.target.value);
                setLimit(60);
              }}
            >
              {equipment.map((n) => (
                <option key={n}>{n}</option>
              ))}
            </select>
          </label>
        </div>
        <label style={{ display: 'flex', alignItems: 'center' }}>
          <input
            type="checkbox"
            checked={photo}
            onChange={(e) => {
              onlyPhoto(e.target.checked);
              setLimit(60);
            }}
          />{' '}
          Только с фото
        </label>
      </div>
      <small role="status">Найдено: {filtered.length}</small>
      {filtered.length ? (
        <div className="gym-library-list">
          {filtered.slice(0, limit).map((name) => (
            <Destination
              key={name}
              icon="lift"
              title={name}
              detail={
                classify(name) + ' · ' + equipmentOf(name) + (favorites.includes(name) ? ' · Избранное' : '')
              }
              onClick={() => setSelected(name)}
            />
          ))}
        </div>
      ) : (
        <EmptyState
          title={
            view === 'favorite' && !favorites.length ? 'Избранных упражнений пока нет' : 'Упражнения не найдены'
          }
        >
          <Button tone="quiet" onClick={reset}>
            Показать все упражнения
          </Button>
        </EmptyState>
      )}
      {filtered.length > limit && <Button onClick={() => setLimit((value) => value + 60)}>Показать ещё</Button>}
      {selected && (
        <Sheet title={selected} onClose={() => setSelected('')}>
          {lookup(selected)?.english && <small>{lookup(selected)?.english}</small>}
          <ExerciseArt name={selected} />
          <Card className="gym-muscle-details">
            <h3>Мышцы</h3>
            <p>{muscleInfo(selected).primary}</p>
            {muscleInfo(selected).secondary.length > 0 && (
              <small>Дополнительно · {muscleInfo(selected).secondary.join(', ')}</small>
            )}
          </Card>
          <Button icon="check" aria-pressed={favorites.includes(selected)} onClick={() => toggle(selected)}>
            {favorites.includes(selected) ? 'Убрать из избранного' : 'В избранное'}
          </Button>
          <a
            className="gym-external-link"
            href={
              'https://www.youtube.com/results?search_query=' +
              encodeURIComponent(selected + ' техника выполнения')
            }
            target="_blank"
            rel="noopener noreferrer"
          >
            Найти видео техники
          </a>
        </Sheet>
      )}
    </section>
  );
}
