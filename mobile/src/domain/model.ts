export type Mode = 'strength' | 'body' | 'cardio' | 'time' | 'interval';
export type SetKind = 'warmup' | 'work' | 'drop' | 'failure';
export type Entry = { id: string; exerciseId: string; name: string; mode: Mode; target: string; seconds: number; rest: number; count: number; superset: string | null };
export type Day = { id: string; name: string; weekday: number | null; entries: Entry[] };
export type Plan = { id: string; name: string; archived: boolean; days: Day[] };
export type SetResult = { id: string; kind: SetKind; weight: number | null; reps: number | null; seconds: number | null; rir: number | null; rpe: number | null; note: string; done: boolean };
export type SessionEntry = Omit<Entry, 'count'> & { sets: SetResult[] };
export type Session = { id: string; planId: string | null; dayId: string | null; title: string; date: string; started: number; finished: number | null; status: 'active' | 'paused' | 'complete'; entries: SessionEntry[] };
export type Profile = { name: string; height: number | null; birthdate: string; goal: string; level: string; schedule: string; avatar: string };
export type Settings = { activePlan: string; rest: number; theme: 'system' | 'light' | 'dark'; units: 'kg' | 'lb'; alerts: boolean; sound: boolean; haptics: boolean; awake: boolean; onboarded: boolean; calories: number; protein: number; fat: number; carbs: number; water: number; trainingReminder?: number; measurementReminder?: number; reminderHour?: number };
export type Nutrients = { calories: number; protein: number; fat: number; carbs: number };
export type Food = Nutrients & { id: string; name: string; serving: number; favorite: boolean };
export type Meal = Nutrients & { id: string; meal: string; date: string; name: string; grams: number };
export type Measurement = { id: string; date: string; name: string; value: number; unit: 'kg' | 'cm' };
export type Photo = { id: string; date: string; file: string; thumbnail: string; measurementId: string | null };
export type CustomExercise = { id: string; name: string; primary: string; secondary: string[]; equipment: string; mode: Mode; notes: string };

export const initialProfile: Profile = { name: '', height: null, birthdate: '', goal: '', level: '', schedule: '', avatar: '' };
export const initialSettings: Settings = { activePlan: 'base', rest: 90, theme: 'system', units: 'kg', alerts: false, sound: true, haptics: true, awake: false, onboarded: false, calories: 0, protein: 0, fat: 0, carbs: 0, water: 0, trainingReminder: 0, measurementReminder: 0, reminderHour: 18 };

export function localDate(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function relativeDate(days: number, start = new Date()) {
  const date = new Date(start);
  date.setDate(date.getDate() + days);
  return localDate(date);
}
