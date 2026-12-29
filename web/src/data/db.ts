// Тонкая обёртка над IndexedDB. У каждого аккаунта своя база — данные разных пользователей
// одного устройства физически разделены.
const STORES = ['records', 'meta', 'blobs', 'copies'] as const
export type StoreName = (typeof STORES)[number]

export const dbName = (account: string) => 'gym4:' + account

export function openDb(account: string): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(dbName(account), 1)
    request.onupgradeneeded = () => {
      for (const name of STORES) if (!request.result.objectStoreNames.contains(name)) request.result.createObjectStore(name)
    }
    request.onsuccess = () => {
      // Другая вкладка обновляет схему — освобождаем соединение, чтобы не блокировать её.
      request.result.onversionchange = () => request.result.close()
      resolve(request.result)
    }
    request.onerror = () => reject(request.error)
    request.onblocked = () => reject(new Error('База данных занята другой вкладкой'))
  })
}

const done = <T>(request: IDBRequest<T>) => new Promise<T>((resolve, reject) => {
  request.onsuccess = () => resolve(request.result)
  request.onerror = () => reject(request.error)
})

export const getAll = <T>(db: IDBDatabase, store: StoreName) => done<T[]>(db.transaction(store).objectStore(store).getAll())
export const getOne = <T>(db: IDBDatabase, store: StoreName, key: string) => done<T | undefined>(db.transaction(store).objectStore(store).get(key))

/** Одна транзакция на пачку: либо записано всё, либо ничего. */
export function write(db: IDBDatabase, ops: {store: StoreName; key: string; value?: unknown}[]): Promise<void> {
  if (!ops.length) return Promise.resolve()
  return new Promise((resolve, reject) => {
    const tx = db.transaction([...new Set(ops.map(op => op.store))], 'readwrite')
    for (const op of ops) {
      const store = tx.objectStore(op.store)
      if (op.value === undefined) store.delete(op.key)
      else store.put(op.value, op.key)
    }
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error)
    tx.onabort = () => reject(tx.error || new Error('Запись прервана'))
  })
}

export const deleteDb = (account: string) => new Promise<void>(resolve => {
  const request = indexedDB.deleteDatabase(dbName(account))
  request.onsuccess = request.onerror = request.onblocked = () => resolve()
})
