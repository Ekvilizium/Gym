import { photoBlob } from './diary-format.js';

export const GymMedia = (() => {
  function operate(name, store, mode, operation) {
    return new Promise((resolve, reject) => {
      const opening = indexedDB.open(name, 1);
      opening.onupgradeneeded = () => {
        if (!opening.result.objectStoreNames.contains(store)) {
          opening.result.createObjectStore(store, { keyPath: 'id' });
        }
      };
      opening.onerror = () => reject(opening.error);
      opening.onblocked = () => reject(new Error('Database is blocked'));
      opening.onsuccess = () => {
        const database = opening.result;
        let transaction;
        try {
          transaction = database.transaction(store, mode);
          const request = operation(transaction.objectStore(store));
          transaction.oncomplete = () => {
            database.close();
            resolve(request?.result);
          };
          transaction.onabort = () => {
            database.close();
            reject(transaction.error ?? new Error('Transaction aborted'));
          };
        } catch (error) {
          database.close();
          reject(error);
        }
      };
    });
  }

  async function photos() {
    const records = await operate('gym-media', 'photos', 'readonly', store => store.getAll());
    return records.map(({id, date, data, mime}) => ({
      id, date, data: data instanceof Blob ? data : new Blob([data], { type: mime }),
    }));
  }

  async function addPhotos(records) {
    if (!records.length) return;
    const existing = new Map((await photos()).map(photo => [photo.id, photo]));
    const writes = [];
    for (const photo of records) {
      const data = await photo.data.arrayBuffer();
      const bytes = new Uint8Array(data);
      const digest = await crypto.subtle.digest('SHA-256', bytes);
      const fingerprint = Array.from(new Uint8Array(digest), n => n.toString(16).padStart(2, '0')).join('');
      const mime = photo.data.type;
      const other = existing.get(photo.id);
      if (other && other.date === photo.date && other.data.type === mime) {
        const old = new Uint8Array(await other.data.arrayBuffer());
        if (old.length === bytes.length && old.every((value, i) => value === bytes[i])) continue;
      }
      const alternate = photo.id + '-' + photo.date + '-' + fingerprint;
      const entry = { id: other ? alternate : photo.id, date: photo.date, data, mime };
      writes.push({ entry, alternate });
      existing.set(entry.id, photo);
    }
    return operate('gym-media', 'photos', 'readwrite', store => {
      for (const { entry, alternate } of writes) {
        const request = store.get(entry.id);
        request.onsuccess = () => {
          if (!request.result) store.put(entry);
          else if (alternate !== entry.id) store.put({ ...entry, id: alternate });
        };
      }
    });
  }

  function deletePhoto(id) {
    return operate('gym-media', 'photos', 'readwrite', store => store.delete(id));
  }

  async function saveBackup(raw, records) {
    const bytes = await Promise.all(records.map(async photo => ({
      id: photo.id, date: photo.date, data: await photo.data.arrayBuffer(), mime: photo.data.type,
    })));
    return operate('gym-diary-backups', 'snapshots', 'readwrite', store =>
      store.put({ id: 'before-import', raw, records: bytes }));
  }

  async function lastBackup() {
    const backup = await operate('gym-diary-backups', 'snapshots', 'readonly', store => store.get('before-import'));
    if (backup) backup.records = backup.records.map(photo => ({
      ...photo, data: photo.data instanceof Blob ? photo.data : new Blob([photo.data], { type: photo.mime }),
    }));
    return backup;
  }

  function saveMigration(raw) {
    return operate('gym-diary-backups', 'snapshots', 'readwrite', store =>
      store.put({ id: 'before-protection', raw }));
  }

  function decodePhoto(record) {
    return { id: record.id, date: record.date, data: photoBlob(record) };
  }

  function encodePhoto(record) {
    if (typeof record.data === 'string') return Promise.resolve(record);
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve({ id: record.id, date: record.date, data: reader.result });
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(record.data);
    });
  }

  return { photos, addPhotos, deletePhoto, saveBackup, lastBackup, saveMigration, decodePhoto, encodePhoto };
})();
