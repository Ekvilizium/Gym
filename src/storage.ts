import { read } from './engine';
import { guestDiaryStore, readDiaryRaw } from './diary-store.js';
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
  const guest = guestDiaryStore();
  const raw = guest.read();
  if (raw === null || !read(raw)) return;
  const state = JSON.parse(raw);
  if (!Array.isArray(state.progressPhotos) || !state.progressPhotos.length) return;
  const copied = parsePhotos(state.progressPhotos);
  await GymMedia.addPhotos(copied.map(GymMedia.decodePhoto));
  delete state.progressPhotos;
  await guest.write(state, raw).result;
}
