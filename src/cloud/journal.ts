import type { Journal, Patch } from './model';

export interface JournalStorage {
  read(owner: string): Promise<Journal | null>;
  replace(owner: string, expected: number | null, next: Journal | null): Promise<boolean>;
}

export interface WriteAheadLog {
  read(owner: string): Patch[];
  save(owner: string, patch: Patch): void;
  remove(owner: string, id: string): void;
}

const writes = 'gym-cloud-pending:';
let tick = 0;

export const browserWriteAhead: WriteAheadLog = {
  read(owner) {
    const prefix = writes + owner + ':';
    const entries: {order: number; patch: Patch}[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (!key?.startsWith(prefix)) continue;
      try {
        const item = JSON.parse(localStorage.getItem(key) ?? 'null');
        if (Number.isFinite(item?.order) && typeof item.patch?.id === 'string' &&
          key === prefix + item.patch.id && Array.isArray(item.patch.records)) entries.push(item);
      } catch { /* Other accounts and unreadable entries are left in place. */ }
    }
    return entries.sort((left,right) => left.order-right.order).map(item => item.patch);
  },
  save(owner, patch) {
    tick = Math.max(Date.now(),tick+1);
    localStorage.setItem(writes+owner+':'+patch.id, JSON.stringify({order:tick,patch}));
  },
  remove(owner, id) {
    localStorage.removeItem(writes+owner+':'+id);
  },
};
const name = 'gym-cloud-work';
const storeName = 'accounts';

function database() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(name, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(storeName);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error('Хранилище облачного дневника занято другой вкладкой.'));
  });
}

async function transaction<T>(
  mode: IDBTransactionMode, action: (store: IDBObjectStore, finish: (value: T) => void) => void,
) {
  const db = await database();
  try {
    return await new Promise<T>((resolve,reject) => {
      const tx = db.transaction(storeName, mode);
      let result: T;
      tx.oncomplete = () => resolve(result);
      tx.onabort = () => reject(tx.error ?? new Error('Не удалось сохранить рабочую копию.'));
      action(tx.objectStore(storeName), value => {result = value;});
    });
  } finally {
    db.close();
  }
}

export const browserJournal: JournalStorage = {
  read(owner) {
    return transaction<Journal | null>('readonly', (store,finish) => {
      const request = store.get(owner);
      request.onsuccess = () => finish(request.result ?? null);
    });
  },
  replace(owner, expected, next) {
    return transaction<boolean>('readwrite', (store,finish) => {
      const request = store.get(owner);
      request.onsuccess = () => {
        const actual = request.result?.generation ?? null;
        if (actual !== expected) {
          finish(false);
          return;
        }
        if (next) store.put(next, owner);
        else store.delete(owner);
        finish(true);
      };
    });
  },
};
