export interface EncodedPhoto {
  id: string;
  date: string;
  data: string;
}

interface Template {
  id: string;
  name: string;
  days: {id: string; name: string; ex: {name: string; sets: number; reps: string}[]}[];
}

export function isDiaryDate(value: unknown): value is string;
export function hasDiaryShape(value: unknown): boolean;
export function legacyDiary(data: unknown, base: Template): {
  version: number;
  plans: Template[];
  active: string;
  sessions: Record<string, unknown>;
  body: unknown[];
  rest: number;
};
export function canDisplayPhoto(mime: string): boolean;
export function parsePhotos(value: unknown): EncodedPhoto[];
export function photoBlob(photo: EncodedPhoto): Blob;
export function parseBackup(raw: string, base: Template): { state: Record<string, unknown> | null; photos: EncodedPhoto[] };
