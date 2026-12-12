import { exerciseId } from './catalog';
import { defaultPlan } from './seed';
import { modeOf } from '../../../src/exerciseMode';
import type { CustomExercise, Entry, Food, Meal, Measurement, Plan, Profile, Session, SetKind, SetResult, Settings } from './model';

type ObjectMap = Record<string, unknown>;
export type PortablePhoto = { id: string; date: string; data: string; measurementId?: string | null };
export type Transfer = { format: 'gym-native-v1'; plans: Plan[]; sessions: Session[]; meals: Meal[]; foods: Food[]; water: { date: string; ml: number }[]; measurements: Measurement[]; photos: PortablePhoto[]; profile: Partial<Profile>; settings: Partial<Settings>; exercises: CustomExercise[]; favorites: string[] };
const blank = (): Transfer => ({ format: 'gym-native-v1', plans: [], sessions: [], meals: [], foods: [], water: [], measurements: [], photos: [], profile: {}, settings: {}, exercises: [], favorites: [] });
const object = (v: unknown): ObjectMap | null => v !== null && typeof v === 'object' && !Array.isArray(v) ? v as ObjectMap : null;
const list = (v: unknown) => (Array.isArray(v) ? v : []).map(object).filter((v): v is ObjectMap => !!v);
const str = (v: unknown, fallback = '') => typeof v === 'string' ? v : fallback;
const num = (v: unknown) => (typeof v === 'number' || typeof v === 'string' && v.trim()) && Number.isFinite(Number(v)) && Number(v) >= 0 ? Number(v) : null;
const dateOK = (date: string) => /^\d{4}-\d{2}-\d{2}$/.test(date) && Number.isFinite(Date.parse(date));
const coded = (label: string, name: string) => `${label}:${encodeURIComponent(name)}`;
const setKinds: SetKind[] = ['work', 'warmup', 'drop', 'failure'];

function entry(item: ObjectMap, id: string): Entry {
  const name = str(item.name, 'Упражнение');
  const target = str(item.reps, '8–12');
  const mode = ['time', 'body', 'cardio', 'interval', 'strength'].includes(str(item.mode)) ? item.mode as Entry['mode'] : modeOf({ name, reps: target });
  return { id, name, exerciseId: exerciseId(name), target, mode, seconds: num(item.seconds) ?? 30,
    count: Math.max(1, Math.min(30, Math.round(num(item.sets) ?? 3))), rest: num(item.rest) ?? 90, superset: str(item.superset) || null };
}

function sets(data: ObjectMap, parent: string): SetResult[] {
  return list(data.rows).map((row, i) => ({ id: `${parent}:set:${i}`, kind: setKinds.includes(row.kind as SetKind) ? row.kind as SetKind : 'work', weight: num(row.w), reps: num(row.r), seconds: num(row.seconds) ?? num(row.duration), rir: num(row.rir), rpe: num(row.rpe), done: !!row.done, note: str(row.note) }));
}

function photosOf(value: unknown): PortablePhoto[] {
  const unique = new Map<string, PortablePhoto>();
  for (const item of list(value)) {
    const date = str(item.date);
    const data = str(item.data);
    const id = str(item.id);
    if (!id || !dateOK(date) || !/^data:image\/(?:jpe?g|png|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(data)) throw new Error('Invalid photo');
    unique.set(id, { id, date, data, measurementId: str(item.measurementId) || null });
  }
  return [...unique.values()];
}

function modern(source: ObjectMap): Transfer {
  for (const column of ['plans', 'sessions', 'meals', 'foods', 'water', 'measurements', 'photos', 'exercises', 'favorites']) if (!Array.isArray(source[column])) throw new Error('Incomplete backup');
  for (const p of list(source.plans)) if (typeof p.id !== 'string' || typeof p.name !== 'string' || !Array.isArray(p.days) || list(p.days).some(day => typeof day.id !== 'string' || !Array.isArray(day.entries) || list(day.entries).some(e => typeof e.id !== 'string' || !Number.isInteger(e.count) || Number(e.count) < 1 || Number(e.count) > 30))) throw new Error('Invalid program');
  for (const workout of list(source.sessions)) if (typeof workout.id !== 'string' || !dateOK(str(workout.date)) || !['complete', 'active', 'paused'].includes(str(workout.status)) || !Array.isArray(workout.entries) || list(workout.entries).some(e => typeof e.id !== 'string' || typeof e.exerciseId !== 'string' || !Array.isArray(e.sets))) throw new Error('Invalid workout');
  return { ...blank(), ...source, photos: photosOf(source.photos) } as Transfer;
}

export function parseTransfer(raw: string): Transfer {
  const outer = object(JSON.parse(raw));
  if (!outer) throw new Error('Invalid file');
  if (outer.format === 'gym-native-v1') return modern(outer);
  const result = blank();
  if (outer.format === 'gym-photos-v1') return { ...result, photos: photosOf(outer.photos) };
  const state = outer.format === 'gym-full-v1' ? object(outer.state) : object(outer['gym-product-v3']) ?? outer;
  if (!state) throw new Error('Invalid backup');
  if (state.version !== 3) {
    const legacy = object(outer['gym-v2']) ?? outer;
    const items = Object.entries(legacy);
    if (!items.length || items.some(([key, value]) => !/^\d{4}-\d{2}-\d{2}\|\d+$/.test(key) || !object(value))) throw new Error('Unsupported backup version');
    result.plans = [defaultPlan];
    result.sessions = items.flatMap(([key, value]) => {
      const [date, dayIndex] = key.split('|');
      const day = defaultPlan.days[Number(dayIndex)];
      const record = object(value)!;
      if (!day || !dateOK(date)) throw new Error('Invalid v2 day');
      const id = coded('web-v2', key);
      return [{ id, date, title: day.name, planId: 'base', dayId: day.id, started: Date.parse(date), finished: null, status: 'paused', entries: day.entries.map(({ count, ...e }, i) => {
        const entryId = `${id}:ex:${i}`;
        const rows = Array.from({ length: count }, (_, j) => ({ w: record[`${i}-${j}-w`], r: record[`${i}-${j}-r`], done: record[`${i}-${j}-done`] }));
        return { ...e, id: entryId, sets: sets({ rows }, entryId) };
      }) }];
    });
    return result;
  }
  if (!Array.isArray(state.plans) || !object(state.sessions)) throw new Error('Incomplete web backup');
  result.plans = list(state.plans).map((p, pi) => {
    const id = coded('web-plan', str(p.id, String(pi)));
    return { id, name: str(p.name, 'Импортированная программа'), archived: false, days: list(p.days).map((d, di) => {
      const dayId = `${id}:day:${str(d.id, String(di))}`;
      const weekday = ['воскресенье', 'понедельник', 'вторник', 'среда', 'четверг', 'пятница', 'суббота'].findIndex(day => str(d.name).toLowerCase().startsWith(day));
      return { id: dayId, name: str(d.name, 'Тренировка'), weekday: weekday < 0 ? null : weekday, entries: list(d.ex).map((e, i) => entry(e, `${dayId}:ex:${i}`)) };
    }) };
  });
  result.sessions = Object.entries(object(state.sessions)!).map(([key, value]) => {
    const s = object(value);
    const [dateFromKey, planKey, dayKey] = key.split('|');
    const date = str(s?.date, dateFromKey);
    if (!s || !dateOK(date) || !Array.isArray(s.ex)) throw new Error('Invalid web workout');
    const planId = coded('web-plan', str(s.plan, planKey));
    const dayId = `${planId}:day:${str(s.day, dayKey)}`;
    const id = coded('web-session', key);
    return { id, title: str(s.name, 'Импортированная тренировка'), date, planId: result.plans.some(p => p.id === planId) ? planId : null, dayId, status: s.finished ? 'complete' : 'paused', started: Date.parse(date), finished: s.finished ? Date.parse(date) : null,
      entries: list(s.ex).map((e, i) => { const { count, ...details } = entry(e, `${id}:ex:${i}`); return { ...details, sets: sets(e, details.id) }; }) };
  });
  const metrics = new Map<string, Measurement>();
  const add = (date: string, name: string, value: number | null) => { if (dateOK(date) && value && value > 0) { const id = coded('web-measure', `${date}:${name}`); metrics.set(id, { id, date, name, value, unit: name === 'Вес' ? 'kg' : 'cm' }); } };
  for (const row of list(state.body)) add(str(row.date), 'Вес', num(row.w ?? row.weight));
  const labels: Record<string, string> = { weight: 'Вес', waist: 'Талия', chest: 'Грудь', hips: 'Бёдра', arm: 'Рука' };
  for (const row of list(state.measurements)) for (const [key, label] of Object.entries(labels)) add(str(row.date), label, num(row[key]));
  result.measurements = [...metrics.values()];
  result.meals = list(state.food).flatMap((meal, i) => {
    const date = str(meal.date);
    return dateOK(date) ? [{ id: coded('web-food', str(meal.id, `${date}:${i}`)), date, name: str(meal.name, 'Продукт'), meal: str(meal.meal, 'Перекус'), grams: num(meal.grams) ?? 100, calories: num(meal.k) ?? 0, protein: num(meal.p) ?? 0, fat: num(meal.f) ?? 0, carbs: num(meal.c) ?? 0 }] : [];
  });
  const waterItems = Array.isArray(state.water) ? list(state.water) : Object.entries(object(state.water) ?? {}).map(([date, ml]) => ({ date, ml }));
  result.water = waterItems.flatMap(row => dateOK(str(row.date)) && num(row.ml) != null ? [{ date: str(row.date), ml: Math.round(num(row.ml)!) }] : []);
  const profile = object(state.profile);
  if (profile) result.profile = { name: str(profile.name), height: num(profile.height), goal: str(profile.goal), level: str(profile.level), birthdate: str(profile.birthdate) };
  const goals = object(state.nutritionGoals);
  result.settings = { rest: num(state.rest) ?? 90, activePlan: coded('web-plan', str(state.active, 'base')), ...(goals ? { calories: num(goals.k) ?? 0, protein: num(goals.p) ?? 0, fat: num(goals.f) ?? 0, carbs: num(goals.c) ?? 0 } : {}), ...(state.theme === 'light' || state.theme === 'dark' ? { theme: state.theme } : {}) };
  result.photos = photosOf([...list(state.progressPhotos), ...list(outer.photos)]);
  return result;
}
