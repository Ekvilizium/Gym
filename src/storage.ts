import { read } from './engine';
import { readDiaryRaw, writeDiary } from './diary-store.js';
import { parsePhotos } from './diary-format.js';
import { GymMedia, type Photo } from './diary-media.js';

export type { Photo };
export const loadState = () => read(readDiaryRaw());
export const listPhotos = GymMedia.photos;
export const deletePhoto = GymMedia.deletePhoto;

export function putPhoto(photo: Photo) {
  return GymMedia.addPhotos([photo]);
}

export async function migrateInlinePhotos() {
  const raw = readDiaryRaw();
  if (raw === null || !read(raw)) return;
  const state = JSON.parse(raw);
  if (!Array.isArray(state.progressPhotos) || !state.progressPhotos.length) return;
  const copied = parsePhotos(state.progressPhotos);
  await GymMedia.addPhotos(copied.map(GymMedia.decodePhoto));
  delete state.progressPhotos;
  await writeDiary(state, raw).result;
}
