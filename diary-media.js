(function (root) {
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

  function photos() {
    return operate('gym-media', 'photos', 'readonly', store => store.getAll());
  }

  function addPhotos(records) {
    return operate('gym-media', 'photos', 'readwrite', store => {
      for (const record of new Map(records.map(photo => [photo.id, photo])).values()) {
        const existing = store.get(record.id);
        existing.onsuccess = () => { if (!existing.result) store.add(record); };
      }
    });
  }

  function deletePhoto(id) {
    return operate('gym-media', 'photos', 'readwrite', store => store.delete(id));
  }

  function saveBackup(raw, records) {
    return operate('gym-diary-backups', 'snapshots', 'readwrite', store =>
      store.put({ id: 'before-import', raw, records }));
  }

  function lastBackup() {
    return operate('gym-diary-backups', 'snapshots', 'readonly', store => store.get('before-import'));
  }

  async function decodePhoto(record) {
    if (!record || typeof record.id !== 'string' || !record.id ||
        !/^\d{4}-\d{2}-\d{2}$/.test(record.date) ||
        typeof record.data !== 'string' ||
        !/^data:image\/(?:jpeg|png|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(record.data)) {
      throw new Error('Invalid progress photo');
    }
    const response = await fetch(record.data);
    return { id: record.id, date: record.date, data: await response.blob() };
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

  root.GymMedia = { photos, addPhotos, deletePhoto, saveBackup, lastBackup, decodePhoto, encodePhoto };
})(globalThis);
