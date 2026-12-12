import { database, lookup } from '../../../src/exerciseDatabase';
import { modeOf } from '../../../src/exerciseMode';
import type { CustomExercise, Entry } from './model';

export type Exercise = CustomExercise & { images?: string[]; english?: string };

export const exercises: Exercise[] = database.map(item => ({
  id: item.id, name: item.name, primary: item.primary, secondary: item.secondary,
  equipment: item.equipment || '—', mode: modeOf({ name: item.english, reps: '' }),
  notes: '', images: item.images, english: item.english,
}));
const byId = new Map(exercises.map(item => [item.id, item]));
export const muscleGroups = ['Грудь', 'Спина', 'Плечи', 'Бицепс', 'Трицепс', 'Пресс', 'Ноги', 'Ягодицы', 'Икры'];

export function findExercise(id: string) { return byId.get(id); }
export function exerciseId(name: string) {
  return lookup(name)?.id ?? `legacy:${name.toLowerCase().trim().replace(/ё/g, 'е').replace(/\s+/g, ' ')}`;
}

export function defaultEntry(id: string, exercise: Exercise, rest: number): Entry {
  const cardio = exercise.mode === 'cardio';
  return { id, exerciseId: exercise.id, name: exercise.name, mode: exercise.mode, count: cardio ? 1 : 3, target: '8–12', seconds: cardio ? 1200 : 30, rest, superset: null };
}
