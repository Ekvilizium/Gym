// Синхронизация: отправляет локальные правки пачками, забирает изменения с сервера по курсору.
// Сеть может пропасть в любой момент: каждая операция идемпотентна (mid), повтор безопасен.
import type {Kind} from '../domain/types'
import type {Change, Store} from './store'

export type SyncState =
  | 'synced'      // всё на сервере
  | 'pending'     // есть неотправленные правки, ждём очереди
  | 'syncing'     // идёт обмен
  | 'offline'     // нет сети — правки копятся на устройстве
  | 'error'       // сервер недоступен или вернул ошибку — повторим
  | 'expired'     // сессия закончилась — нужен повторный вход
  | 'storage'     // не удалось записать на устройство
export type SyncStatus = {state: SyncState; pending: number; lastSync?: number; conflicts: number; message?: string}

export type SyncResponse = {
  applied: {kind: Kind; id: string; rev: number}[]
  conflicts: {kind: Kind; id: string; rev: number; data: Record<string, unknown> | null}[]
  rejected: {kind: Kind; id: string}[]
  changes: Change[]
  more: boolean
  cursor: number
}
export type Api = {
  sync(body: {account: string; since: number; push: unknown[]}, signal?: AbortSignal): Promise<SyncResponse>
  upload?(id: string, blob: Blob, signal?: AbortSignal): Promise<void>
}
export class ApiError extends Error {
  readonly status: number
  constructor(status: number, message: string) { super(message); this.status = status }
}

const BATCH = 100
const DELAYS = [2_000, 5_000, 15_000, 30_000, 60_000]

export class Sync {
  private store: Store
  private api: Api
  private online: () => boolean
  private running: Promise<void> | null = null
  private again = false
  private timer: ReturnType<typeof setTimeout> | undefined
  private failures = 0
  private listeners = new Set<() => void>()
  private stopped = false
  private unsubscribe: () => void
  private status: SyncStatus
  private fullResync = false

  constructor(store: Store, api: Api, online: () => boolean = () => (typeof navigator === 'undefined' ? true : navigator.onLine)) {
    this.store = store; this.api = api; this.online = online
    this.status = {state: store.dirtyCount() ? 'pending' : 'synced', pending: store.dirtyCount(), conflicts: 0, lastSync: store.getMeta('lastSync')}
    // Любая локальная правка ставит синхронизацию в очередь; короткая пауза склеивает серию правок.
    let seen = store.dirtyCount()
    this.unsubscribe = store.subscribe(() => {
      const count = store.dirtyCount()
      if (store.writeError) this.set({state: 'storage', pending: count, message: 'Не удалось сохранить на устройство'})
      else if (count !== this.status.pending) this.set({pending: count, state: this.running ? 'syncing' : count ? (this.online() ? 'pending' : 'offline') : this.status.state === 'pending' ? 'synced' : this.status.state})
      if (count > seen || (count && !this.running)) this.schedule(800)
      seen = count
    })
  }

  subscribe = (listener: () => void) => { this.listeners.add(listener); return () => { this.listeners.delete(listener) } }
  getStatus = () => this.status
  private set(patch: Partial<SyncStatus>) {
    const next = {...this.status, ...patch}
    if ('message' in patch === false && next.state !== 'error' && next.state !== 'storage') delete next.message
    if (JSON.stringify(next) === JSON.stringify(this.status)) return
    this.status = next
    for (const listener of [...this.listeners]) listener()
  }

  schedule(delay = 0) {
    if (this.stopped) return
    clearTimeout(this.timer)
    this.timer = setTimeout(() => void this.run(), delay)
  }
  stop() { this.stopped = true; clearTimeout(this.timer); this.unsubscribe(); this.listeners.clear() }
  /** Полная сверка с сервером: перечитать всё и дослать то, чего на сервере нет. */
  resync() { this.fullResync = true; void this.store.setMeta('cursor', 0); return this.run() }
  dismissConflicts() { this.set({conflicts: 0}) }

  /** Полный цикл синхронизации. Повторный вызов во время работы ставит ещё один проход. */
  run(): Promise<void> {
    if (this.stopped) return Promise.resolve()
    if (this.running) { this.again = true; return this.running }
    clearTimeout(this.timer)
    this.running = this.cycle().finally(() => {
      this.running = null
      if (this.again && !this.stopped) { this.again = false; this.schedule(0) }
    })
    return this.running
  }

  private async cycle() {
    if (!this.online()) { this.set({state: 'offline', pending: this.store.dirtyCount()}); return }
    this.set({state: 'syncing'})
    try {
      await this.store.flush()
      await this.uploadBlobs()
      let conflicts = 0, more = true, guard = 0
      const full = this.fullResync
      const seen = new Set<string>()
      while (more && guard++ < 100) {
        const batch = this.store.dirty().sort((a, b) => a.at - b.at).slice(0, BATCH)
        const sent = new Map(batch.map(record => [record.kind + '\u0000' + record.id, record.mid!]))
        const response = await this.api.sync({
          account: this.store.account, since: this.store.getMeta<number>('cursor') || 0,
          push: batch.map(record => ({mid: record.mid, kind: record.kind, id: record.id, base: record.rev, data: record.data})),
        })
        this.store.acknowledge(response.applied, sent)
        for (const item of response.rejected) this.store.park(item.kind, item.id)
        // Конфликт приходит с актуальной серверной версией: локальная правка остаётся поверх
        // новой ревизии и уйдёт следующим проходом, серверный вариант сохраняется в копиях.
        conflicts += this.store.merge(response.conflicts, undefined, true)
        conflicts += this.store.merge(response.changes, response.cursor, full)
        if (full) for (const change of response.changes) seen.add(change.kind + '\u0000' + change.id)
        const progressed = response.applied.length + response.conflicts.length + response.rejected.length
        more = response.more || (this.store.dirtyCount() > 0 && progressed > 0)
      }
      if (full) {
        // Сервер восстановлен из резервной копии и чего-то не знает — отправляем это заново.
        this.fullResync = false
        this.store.reupload(seen)
        if (this.store.dirtyCount()) this.again = true
      }
      await this.store.flush()
      this.failures = 0
      const lastSync = Date.now()
      void this.store.setMeta('lastSync', lastSync)
      const pending = this.store.dirtyCount()
      this.set({state: pending ? 'pending' : 'synced', pending, lastSync, conflicts: this.status.conflicts + conflicts})
      if (pending) this.schedule(1000)
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) { this.set({state: 'expired', pending: this.store.dirtyCount(), message: 'Сеанс завершён'}); return }
      const offline = !this.online()
      this.set({state: offline ? 'offline' : 'error', pending: this.store.dirtyCount(), message: offline ? undefined : 'Сервер недоступен'})
      // Нарастающая пауза, чтобы не долбить лежащий сервер.
      this.schedule(DELAYS[Math.min(this.failures++, DELAYS.length - 1)])
    }
  }

  /** Фото сначала загружается файлом; запись о нём уходит только после этого. */
  private async uploadBlobs() {
    if (!this.api.upload) return
    for (const id of await this.store.blobKeys()) {
      const entry = await this.store.blob(id)
      if (!entry || entry.uploaded) continue
      await this.api.upload(id, entry.blob)
      await this.store.saveBlob(id, entry.blob, true)
    }
  }
}
