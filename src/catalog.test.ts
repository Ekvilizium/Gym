import { expect, it } from 'vitest';
import {
  database,
  lookup,
  displayName,
  catalogNames,
  loadPersonalCatalog,
  normalize,
  matchesExercise,
} from './exerciseDatabase';
import { defaults } from './exerciseMode';
import { extras, classify } from './exerciseCatalog';
import { identity } from './training';
it('keeps each exercise independently selectable in Russian', () => {
  expect(database).toHaveLength(1081);
  expect(new Set(database.map((e) => e.id)).size).toBe(database.length);
  expect(new Set(database.map((e) => normalize(e.name))).size).toBe(database.length);
  for (const x of database) {
    expect(x.name).toMatch(/[а-яё]/i);
    expect(lookup(x.name)?.id, x.name).toBe(x.id);
    if (x.english) expect(identity(x.english), x.english).toBe(x.id);
  }
  expect(catalogNames(extras.map((x) => x[0]))).toHaveLength(1081);
});
it('preserves favourites, exercise IDs and media across language changes', () => {
  expect(displayName('Barbell Bench Press - Medium Grip')).toBe('Жим штанги лёжа');
  expect(lookup('Жим штанги лёжа')?.images).toEqual(lookup('Barbell Bench Press - Medium Grip')?.images);
  expect(database.filter((x) => x.images.length)).toHaveLength(873);
  expect(defaults('Гребной тренажёр').mode).toBe('cardio');
  expect(defaults('Подтягивания в гравитроне широким хватом').mode).toBe('strength');
  expect(defaults('Боковая планка').mode).toBe('time');
});
it.each([
  'жим лежа',
  'хаммер грудь',
  'верхний блок',
  'подтягивания гравитрон',
  'жим смита',
  'орбитрек',
  'гребля',
  'жим гантелями',
  'bench press',
  'тяга вертикального блока',
  'ягодичный мост тренажер',
  'супермен',
  'пек дек',
])('finds %s', (query) => {
  expect(database.some((x) => matchesExercise(x.name, query))).toBe(true);
});
it('switches custom libraries with the active diary', () => {
  const item = { ...database[0], id: 'personal-test', name: 'Тренажёр номер 19', primary: 'Шея', mode: 'time' };
  loadPersonalCatalog(JSON.stringify({ training: { custom: [item] } }));
  expect(classify(item.name)).toBe('Шея');
  expect(defaults(item.name).mode).toBe('time');
  expect(catalogNames([])).toContain(item.name);
  loadPersonalCatalog(null);
  expect(lookup(item.name)).toBeUndefined();
});

import { volume, suggest } from './engine';
it('keeps counterweights out of lifted volume and progression', () => {
  const e = { name: 'Подтягивания в гравитроне широким хватом', reps: '10', rows: [{ done: true, w: 30, r: 10 }] };
  expect(suggest(e)).toBeNull();
  expect(
    volume({ date: '', finished: true, ex: [e, { ...e, name: 'Жим платформы гравитрона одной ногой' }] }),
  ).toBe(300);
});
