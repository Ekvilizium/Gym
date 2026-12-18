import { defaultPlan } from '../bootstrap';
import { hasDiaryShape } from '../diary-format.js';

const SETTINGS = '@settings';
const metadata = [
  'active', 'plans', 'rest', 'body', 'measurements', 'profile', 'food', 'water',
  'training', 'nutritionGoals', 'theme', 'accent',
] as const;
const workoutKey = /^\d{4}-\d{2}-\d{2}\|[^|]+\|[^|]+$/;

export type Payload = Record<string, unknown>;
export type Diary = Payload & {version: 3; sessions: Record<string, Payload>};
export type Entry = {revision: number; value: Payload | null};
export type Records = Record<string, Entry>;
export type Patch = {id: string; records: (Entry & {key: string})[]};
export type Journal = {generation: number; base: Records; pending: Patch[]; recovery?: string};
export type ApplyResult = {status: 'applied'} | {status: 'conflict'; keys: string[]};

export const emptyJournal = (base: Records = {}): Journal => ({generation: 0, base, pending: []});
const own = (object: object, key: string) => Object.hasOwn(object, key);
const object = (value: unknown): value is Payload =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

export function parseDiary(raw: string): Diary {
  const state = JSON.parse(raw);
  if (!hasDiaryShape(state)) throw new Error('Не удалось прочитать дневник.');
  return state;
}

export function parseRecords(raw: unknown): Records {
  if (!object(raw)) throw new Error('Некорректный ответ базы данных.');
  const records: Records = {};
  for (const [key, entry] of Object.entries(raw)) {
    if ((key !== SETTINGS && !workoutKey.test(key)) || !object(entry) ||
      typeof entry.revision !== 'number' || !Number.isSafeInteger(entry.revision) || entry.revision < 1 ||
      (entry.value !== null && !object(entry.value))) {
      throw new Error('Некорректная запись в базе данных.');
    }
    if (entry.value && own(entry.value, 'progressPhotos')) throw new Error('Архив содержит данные фото.');
    records[key] = {revision: entry.revision, value: entry.value};
  }
  parseDiary(JSON.stringify(diaryFrom(records)));
  return records;
}

export function diaryFrom(records: Records): Diary {
  const settings = records[SETTINGS]?.value;
  const state: Diary = {
    active: defaultPlan.id,
    plans: [defaultPlan],
    rest: 90,
    body: [],
    version: 3,
    sessions: {},
  };
  if (settings) {
    for (const key of metadata) if (own(settings, key)) state[key] = settings[key];
  }
  for (const [key, entry] of Object.entries(records)) {
    if (key !== SETTINGS && entry.value) state.sessions[key] = entry.value;
  }
  return state;
}

function settingsFrom(state: Diary) {
  return Object.fromEntries(metadata.filter(key => own(state, key)).map(key => [key,state[key]]));
}

export function makePatch(before: Diary, after: Diary, records: Records, id: string): Patch {
  const patch: Patch = {id, records: []};
  function change(key: string, old: Payload | null, value: Payload | null) {
    if (JSON.stringify(old) !== JSON.stringify(value)) {
      patch.records.push({key, value, revision: records[key]?.revision ?? 0});
    }
  }
  change(SETTINGS, settingsFrom(before), settingsFrom(after));
  for (const key of new Set([...Object.keys(before.sessions), ...Object.keys(after.sessions)])) {
    if (!workoutKey.test(key)) throw new Error('Некорректная дата тренировки.');
    change(key, before.sessions[key] ?? null, after.sessions[key] ?? null);
  }
  return patch;
}

export function applyPatch(base: Records, patch: Patch): Records {
  const records = {...base};
  for (const {key, value, revision} of patch.records) records[key] = {value, revision: revision + 1};
  return records;
}

export function projected(journal: Journal) {
  return journal.pending.reduce(applyPatch, journal.base);
}

export function compact(journal: Journal): Journal {
  const recent = Object.keys(journal.base).filter(key => key !== SETTINGS && journal.base[key].value)
    .sort().reverse().slice(0, 30);
  const needed = new Set([SETTINGS, ...recent, ...journal.pending.flatMap(patch => patch.records.map(record => record.key))]);
  return {...journal, base: Object.fromEntries(Object.entries(journal.base).filter(([key]) => needed.has(key)))};
}

export function importLocalDiary(current: Diary, records: Records, source: Diary): Diary {
  const cloudEmpty = !records[SETTINGS] && !Object.keys(records).length;
  if (cloudEmpty) return {...settingsFrom(source), version: 3, sessions: {...source.sessions}};

  const imported: Diary = {...current, sessions: {...current.sessions}};
  // Existing sessions and tombstones belong to the account and take precedence.
  for (const [key, value] of Object.entries(source.sessions)) {
    if (!own(records,key)) imported.sessions[key] = value;
  }
  const plans = Array.isArray(current.plans) ? current.plans : [];
  const existing = new Set(plans.map(plan => plan.id));
  imported.plans = [...plans, ...(Array.isArray(source.plans) ? source.plans.filter(plan => !existing.has(plan.id)) : [])];
  return imported;
}
