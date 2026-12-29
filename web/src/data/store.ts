// Локальное хранилище дневника: память — источник для интерфейса, IndexedDB — долговременная копия.
// Любая правка сначала сохраняется на устройстве и только потом уходит на сервер.
import type {DataOf, Kind, Rec} from '../domain/types'
import {getAll, openDb, write, type StoreName} from './db'

export type Stored = Rec & {mid?: string}
export type Change = {kind: Kind; id: string; rev: number; data: Record<string, unknown> | null; seq: number}
export type Copy = {key: string; kind: Kind; id: string; data: unknown; at: number; reason: 'conflict' | 'import'}

const keyOf = (kind: string, id: string) => kind + '\u0000' + id
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

export class Store {
  readonly account: string
  private db!: IDBDatabase
  private records = new Map<string, Stored>()
  private lists = new Map<Kind, {id: string; data: unknown}[]>()
  private listeners = new Set<() => void>()
  private pending: Promise<void> = Promise.resolve()
  private meta = new Map<string, unknown>()
  /** Счётчик изменений — для useSyncExternalStore. */
  version = 0
  /** Последняя ошибка записи на устройство (переполнено хранилище и т. п.). */
  writeError: Error | null = null

  private constructor(account: string) { this.account = account }

  static async open(account: string) {
    const store = new Store(account)
    store.db = await openDb(account)
    for (const record of await getAll<Stored>(store.db, 'records')) store.records.set(keyOf(record.kind, record.id), record)
    const tx = store.db.transaction('meta').objectStore('meta')
    await new Promise<void>((resolve, reject) => {
      const cursor = tx.openCursor()
      cursor.onsuccess = () => {
        const c = cursor.result
        if (!c) return resolve()
        store.meta.set(String(c.key), c.value); c.continue()
      }
      cursor.onerror = () => reject(cursor.error)
    })
    store.replayWal()
    return store
  }
  close() { this.db.close(); this.listeners.clear() }

  subscribe = (listener: () => void) => { this.listeners.add(listener); return () => { this.listeners.delete(listener) } }
  getVersion = () => this.version
  private emit(kinds: Iterable<Kind>) {
    for (const kind of kinds) this.lists.delete(kind)
    this.version++
    for (const listener of [...this.listeners]) listener()
  }
  private persist(ops: {store: StoreName; key: string; value?: unknown}[]) {
    // Транзакция открывается сразу, а не после предыдущих: IndexedDB сам выполняет их в порядке создания.
    // Так между касанием и началом записи на диск нет ожидания.
    const job = write(this.db, ops).then(
      () => { this.writeError = null },
      error => { this.writeError = error as Error; this.emit([]) })
    this.pending = Promise.all([this.pending, job]).then(() => {})
    return job
  }

  // ── Страховочный журнал ───────────────────────────────────────────────────────────────
  // Запись в IndexedDB асинхронна: если приложение закрыть или перезагрузить в ту же секунду, транзакция может
  // не успеть завершиться. Поэтому каждая правка пользователя сначала синхронно кладётся в localStorage и
  // убирается оттуда, когда IndexedDB подтвердил запись. При открытии уцелевшие правки дочитываются.
  private wal = new Map<string, Stored | {kind: Kind; id: string; gone: true; at: number}>()
  private walKey() { return 'gym4:wal:' + this.account }
  private saveWal() {
    try {
      if (!this.wal.size) { localStorage.removeItem(this.walKey()); return }
      const text = JSON.stringify([...this.wal.values()])
      if (text.length < 1_500_000) localStorage.setItem(this.walKey(), text)     // большие пачки (импорт) журналом не страхуются
    } catch { /* нет места или хранилище недоступно — остаётся обычная запись */ }
  }
  private replayWal() {
    let entries: unknown
    try { entries = JSON.parse(localStorage.getItem(this.walKey()) || '[]') } catch { entries = [] }
    if (!Array.isArray(entries) || !entries.length) return
    const ops: {store: StoreName; key: string; value?: unknown}[] = []
    for (const entry of entries) {
      if (!entry || typeof entry.kind !== 'string' || typeof entry.id !== 'string') continue
      const key = keyOf(entry.kind, entry.id), current = this.records.get(key)
      if (entry.gone) { if (current && (current.at ?? 0) <= entry.at) { this.records.delete(key); ops.push({store: 'records', key}) } continue }
      if (current && (current.mid === entry.mid || (current.at ?? 0) > (entry.at ?? 0))) continue   // уже на диске или на диске новее
      // Ревизия берётся с диска: подтверждение сервера могло успеть записаться позже журнала.
      const restored: Stored = {...entry, rev: Math.max(entry.rev ?? 0, current?.rev ?? 0), dirty: true}
      this.records.set(key, restored); ops.push({store: 'records', key, value: restored})
    }
    this.wal.clear()
    if (ops.length) void this.persist(ops).then(() => this.saveWal()); else this.saveWal()
  }
  /** Дожидается, пока все правки лягут на диск. */
  flush() { return this.pending }

  get<K extends Kind>(kind: K, id: string): DataOf[K] | undefined {
    return (this.records.get(keyOf(kind, id))?.data ?? undefined) as DataOf[K] | undefined
  }
  /** Живые (не удалённые) записи типа. Массив стабилен, пока тип не менялся. */
  list<K extends Kind>(kind: K): {id: string; data: DataOf[K]}[] {
    let cached = this.lists.get(kind)
    if (!cached) {
      cached = []
      for (const record of this.records.values()) if (record.kind === kind && record.data) cached.push({id: record.id, data: record.data})
      this.lists.set(kind, cached)
    }
    return cached as {id: string; data: DataOf[K]}[]
  }
  raw(kind: Kind, id: string) { return this.records.get(keyOf(kind, id)) }
  all() { return [...this.records.values()] }
  dirty() { return [...this.records.values()].filter(record => record.dirty) }
  dirtyCount() { let n = 0; for (const record of this.records.values()) if (record.dirty) n++; return n }

  /** Сохранить запись. `null` — удалить (надгробие уйдёт на сервер). */
  put<K extends Kind>(kind: K, id: string, data: DataOf[K] | null) {
    return this.putMany([{kind, id, data}])
  }
  putMany(items: {kind: Kind; id: string; data: unknown | null}[]) {
    const ops = [], kinds = new Set<Kind>()
    for (const {kind, id, data} of items) {
      const key = keyOf(kind, id), previous = this.records.get(key)
      if (previous ? same(previous.data, data) : data === null) continue
      const next: Stored = {kind, id, rev: previous?.rev ?? 0, data: data as Stored['data'], at: Date.now(), dirty: true, mid: crypto.randomUUID()}
      // Запись, созданная и удалённая до первой отправки, серверу не нужна.
      if (data === null && next.rev === 0) { this.records.delete(key); ops.push({store: 'records' as const, key}); this.wal.set(key, {kind, id, gone: true, at: next.at!}) }
      else { this.records.set(key, next); ops.push({store: 'records' as const, key, value: next}); this.wal.set(key, next) }
      kinds.add(kind)
    }
    if (!ops.length) return this.pending
    this.saveWal()
    const written = new Map(ops.map(op => [op.key, this.wal.get(op.key)]))
    const saved = this.persist(ops).then(() => {
      // Из журнала уходит только то, что не успели изменить ещё раз.
      if (this.writeError) return                               // диск не принял — правка остаётся в журнале
      for (const [key, entry] of written) if (this.wal.get(key) === entry) this.wal.delete(key)
      this.saveWal()
    })
    this.emit(kinds)
    return saved
  }
  /** Изменить запись функцией. Возвращает false, если записи нет. */
  update<K extends Kind>(kind: K, id: string, change: (draft: DataOf[K]) => void) {
    const current = this.get(kind, id)
    if (!current) return false
    const draft = structuredClone(current)
    change(draft)
    void this.put(kind, id, draft)
    return true
  }

  // ── Вызывается синхронизацией ─────────────────────────────────────────────────────────
  /** Сервер подтвердил отправленную версию записи. */
  acknowledge(applied: {kind: Kind; id: string; rev: number}[], sent: Map<string, string>) {
    const ops = []
    for (const {kind, id, rev} of applied) {
      const key = keyOf(kind, id), record = this.records.get(key)
      if (!record) continue
      // Если запись успели изменить, пока шёл запрос, она остаётся «грязной», но уже от новой ревизии.
      const settled = record.mid === sent.get(key)
      const next: Stored = {...record, rev, dirty: settled ? undefined : true, mid: settled ? undefined : record.mid}
      if (settled && next.data === null) { this.records.delete(key); ops.push({store: 'records' as const, key}) }
      else { this.records.set(key, next); ops.push({store: 'records' as const, key, value: next}) }
    }
    void this.persist(ops)
    this.emit([])
  }
  /**
   * Принять изменения с сервера. Если запись изменена и здесь, и там — побеждает локальная
   * правка (её увидит пользователь, который сейчас держит устройство), а серверная версия
   * сохраняется в «копиях», чтобы ничего не пропало бесследно.
   */
  merge(changes: Pick<Change, 'kind' | 'id' | 'rev' | 'data'>[], cursor?: number, force = false) {
    const ops: {store: StoreName; key: string; value?: unknown}[] = [], kinds = new Set<Kind>()
    let conflicts = 0
    for (const change of changes) {
      const key = keyOf(change.kind, change.id), local = this.records.get(key)
      if (local && change.rev <= local.rev && !(force && (local.dirty || change.rev < local.rev || !same(local.data, change.data)))) continue   // эхо собственной записи
      if (local?.dirty && !same(local.data, change.data)) {
        if (change.data) {
          const copy: Copy = {key: key + '\u0000' + change.rev, kind: change.kind, id: change.id, data: change.data, at: Date.now(), reason: 'conflict'}
          ops.push({store: 'copies', key: copy.key, value: copy})
          conflicts++
        }
        const rebased: Stored = {...local, rev: change.rev}
        this.records.set(key, rebased); ops.push({store: 'records', key, value: rebased})
        continue
      }
      if (change.data === null) { this.records.delete(key); ops.push({store: 'records', key}) }
      else {
        const next: Stored = {kind: change.kind, id: change.id, rev: change.rev, data: change.data as Stored['data'], at: local?.at ?? Date.now()}
        this.records.set(key, next); ops.push({store: 'records', key, value: next})
      }
      kinds.add(change.kind)
    }
    if (cursor !== undefined && cursor !== this.meta.get('cursor')) { this.meta.set('cursor', cursor); ops.push({store: 'meta', key: 'cursor', value: cursor}) }
    if (ops.length) void this.persist(ops)
    if (kinds.size || conflicts) this.emit(kinds)
    return conflicts
  }
  /** После полной сверки: записи, которых сервер не вернул, считаются новыми и отправляются заново. */
  reupload(seen: Set<string>) {
    const ops = []
    for (const [key, record] of this.records) {
      if (seen.has(key) || record.dirty || !record.data) continue
      const next: Stored = {...record, rev: 0, dirty: true, mid: crypto.randomUUID()}
      this.records.set(key, next); ops.push({store: 'records' as const, key, value: next})
    }
    if (ops.length) { void this.persist(ops); this.emit([]) }
  }
  /** Сервер отклонил запись как некорректную: снимаем её с очереди, чтобы не блокировать остальные. */
  park(kind: Kind, id: string) {
    const key = keyOf(kind, id), record = this.records.get(key)
    if (!record) return
    const copy: Copy = {key: key + '\u0000rejected', kind, id, data: record.data, at: Date.now(), reason: 'conflict'}
    const next = {...record, dirty: undefined, mid: undefined}
    this.records.set(key, next)
    void this.persist([{store: 'copies', key: copy.key, value: copy}, {store: 'records', key, value: next}])
    this.emit([])
  }

  getMeta<T>(key: string): T | undefined { return this.meta.get(key) as T | undefined }
  setMeta(key: string, value: unknown) {
    this.meta.set(key, value)
    return this.persist([{store: 'meta', key, value}])
  }
  copies() { return getAll<Copy>(this.db, 'copies') }
  clearCopies(keys: string[]) { return this.persist(keys.map(key => ({store: 'copies' as const, key}))) }

  // ── Файлы фото: лежат локально, пока не загружены, и как офлайн-кеш после ──────────────
  // Хранятся байты, а не Blob: Safari в приватном режиме и некоторые сборки WebKit не умеют класть Blob в IndexedDB.
  async saveBlob(id: string, blob: Blob, uploaded = false) {
    const bytes = await blob.arrayBuffer()
    return this.persist([{store: 'blobs', key: id, value: {bytes, type: blob.type || 'image/jpeg', uploaded}}])
  }
  async blob(id: string) {
    const stored = await new Promise<{bytes?: ArrayBuffer; type?: string; blob?: Blob; uploaded: boolean} | undefined>((resolve, reject) => {
      const request = this.db.transaction('blobs').objectStore('blobs').get(id)
      request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error)
    })
    if (!stored) return undefined
    const blob = stored.bytes ? new Blob([stored.bytes], {type: stored.type || 'image/jpeg'}) : stored.blob
    return blob ? {blob, uploaded: stored.uploaded} : undefined
  }
  async blobKeys() {
    return new Promise<string[]>((resolve, reject) => {
      const request = this.db.transaction('blobs').objectStore('blobs').getAllKeys()
      request.onsuccess = () => resolve(request.result.map(String)); request.onerror = () => reject(request.error)
    })
  }
  dropBlob(id: string) { return this.persist([{store: 'blobs', key: id}]) }
}
