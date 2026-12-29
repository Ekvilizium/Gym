import type { EncodedPhoto } from './diary-format.js';

export interface Photo {
  id: string;
  date: string;
  data: Blob;
}

export const GymMedia: {
  photos(): Promise<Photo[]>;
  addPhotos(records: Photo[]): Promise<void>;
  deletePhoto(id: string): Promise<void>;
  saveBackup(raw: string, records: Photo[]): Promise<void>;
  lastBackup(): Promise<{raw: string; records: Photo[]} | undefined>;
  saveMigration(raw: string): Promise<void>;
  decodePhoto(record: EncodedPhoto): Photo;
  encodePhoto(record: Photo): Promise<EncodedPhoto>;
};
