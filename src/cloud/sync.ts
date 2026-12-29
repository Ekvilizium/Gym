import { CHANGE_EVENT, ERROR_EVENT, type DiaryStore } from '../diary-store.js';
import type { JournalStorage, WriteAheadLog } from './journal';
import {
  applyPatch, compact, diaryFrom, emptyJournal, importLocalDiary, makePatch, parseDiary, projected,
  type ApplyResult, type Diary, type Journal, type Patch, type Records,
} from './model';

export type SyncStatus = 'synced' | 'saving' | 'pending' | 'syncing' | 'offline' | 'conflict' | 'error';
export type SyncState = {status: SyncStatus; pending: number; recovery?: string};
export interface CloudApi {
  read(signal?: AbortSignal): Promise<Records>;
  apply(patch: Patch, signal?: AbortSignal): Promise<ApplyResult>;
}

type Options = {
  account: string;
  api: CloudApi;
  storage: JournalStorage;
  writeAhead?: WriteAheadLog;
  online?: () => boolean;
  uuid?: () => string;
  notify?: (type: string, detail?: {raw?: string; message: string}) => void;
};
type Staged = {patch: Patch; finish: (ok: boolean) => void};

export type AccountDiary = DiaryStore & {
  synchronize(): Promise<void>;
  useCloudVersion(): Promise<void>;
  getStatus(): SyncState;
  subscribe(callback: () => void): () => void;
  importLocal(raw: string): Promise<boolean>;
  close(eraseSynced?: boolean): Promise<void>;
};

export async function openAccountDiary({
  account, api, storage, writeAhead, online = () => navigator.onLine, uuid = () => crypto.randomUUID(),
  notify = (type, detail) => window.dispatchEvent(new CustomEvent(type, {detail})),
}: Options): Promise<AccountDiary> {
  let journal = await storage.read(account);
  if (!journal) {
    const first = emptyJournal(await api.read());
    if (await storage.replace(account, null, compact(first))) journal = first;
    else journal = await storage.read(account);
  }
  if (!journal) throw new Error('Не удалось открыть рабочую копию аккаунта.');
  let current: Journal = journal;
  let closed = false;
  let serial: Promise<unknown> = Promise.resolve();
  let network: Promise<void> | null = null;
  let saving = false;
  let visibleRevision = 0;
  let status: SyncStatus = online() ? 'pending' : 'offline';
  const controller = new AbortController();
  const staged: Staged[] = [];
  const listeners = new Set<() => void>();

  function forget(patch: Patch) {
    try { writeAhead?.remove(account,patch.id); } catch { /* Replaying an archived patch is idempotent. */ }
  }
  try {
    for (const patch of writeAhead?.read(account) ?? []) {
      if (current.pending.some(existing => existing.id === patch.id)) forget(patch);
      else staged.push({patch,finish:()=>{}});
    }
  } catch { /* IndexedDB remains available if the small write-ahead log cannot be read. */ }

  const currentRecords = () => staged.reduce((base, item) => applyPatch(base, item.patch), projected(current));
  let content = JSON.stringify(diaryFrom(currentRecords()));
  const raw = () => JSON.stringify({...JSON.parse(content), revision: visibleRevision});
  let syncState: SyncState = {status, pending: current.pending.length, recovery: current.recovery};

  function publish(nextStatus = status) {
    status = nextStatus;
    const next = JSON.stringify(diaryFrom(currentRecords()));
    const changed = content !== next;
    if (changed) { content = next; visibleRevision++; }
    syncState = {status, pending: current.pending.length + staged.length, recovery: current.recovery};
    if (closed) return;
    if (changed) notify(CHANGE_EVENT);
    listeners.forEach(listener => listener());
  }

  function enqueue<T>(task: () => Promise<T> | T) {
    const operation = serial.then(task);
    serial = operation.catch(() => {});
    return operation;
  }

  async function replace(next: Journal) {
    const revised = {...next, generation: current.generation + 1};
    if (await storage.replace(account, current.generation, compact(revised))) {
      current = revised;
      return true;
    }
    const latest = await storage.read(account);
    if (!latest) throw new Error('Рабочая копия аккаунта изменилась.');
    current = latest;
    return false;
  }

  function saveStaged() {
    if (saving) return;
    saving = true;
    void enqueue(async () => {
      while (staged.length) {
        const writing = staged[0];
        const fallback = raw();
        try {
          if (!await replace({...current,pending:[...current.pending,writing.patch]}) &&
              !current.pending.some(patch => patch.id === writing.patch.id)) {
            throw new Error('Дневник изменился в другой вкладке.');
          }
          forget(writing.patch);
          staged.shift();
          writing.finish(true);
          publish(status === 'conflict' ? status : staged.length ? 'saving' : online() ? 'pending' : 'offline');
        } catch {
          for (const item of staged.splice(0)) item.finish(false);
          publish('error');
          if (!closed) notify(ERROR_EVENT, {raw: fallback, message: 'Не удалось записать изменения.'});
        }
      }
    }).finally(() => {
      saving = false;
      if (staged.length) saveStaged();
      if (current.pending.length && status !== 'conflict') void synchronize();
    });
  }

  function write(state: object, expected = raw()) {
    if (closed || expected !== raw()) throw new Error('Дневник обновился. Повтори последнее действие.');
    const candidate = parseDiary(JSON.stringify(state));
    const patch = makePatch(parseDiary(raw()), candidate, currentRecords(), uuid());
    if (!patch.records.length) return {raw: raw(), result: Promise.resolve(true)};
    try { writeAhead?.save(account,patch); } catch { /* Confirm durability only after IndexedDB saves it. */ }
    let finish!: (ok: boolean) => void;
    const result = new Promise<boolean>(resolve => {finish = resolve;});
    staged.push({patch, finish});
    publish(status === 'conflict' ? status : 'saving');
    saveStaged();
    return {raw: raw(), result};
  }

  async function cycle() {
    if (!online()) { publish('offline'); return; }
    publish('syncing');
    try {
      while (!closed) {
        const head = await enqueue(() => current.pending[0]);
        if (closed) return;
        if (head) {
          const result = await api.apply(head, controller.signal);
          if (closed) return;
          if (result.status === 'conflict') { publish('conflict'); return; }
          await enqueue(async () => {
            if (!closed && current.pending[0]?.id === head.id) {
              await replace({...current,base:applyPatch(current.base,head),pending:current.pending.slice(1)});
              publish();
            }
          });
          continue;
        }
        const downloaded = await api.read(controller.signal);
        const finished = await enqueue(async () => {
          if (closed) return true;
          if (current.pending.length || staged.length) return false;
          if (!await replace({...current,base:downloaded})) return false;
          publish('synced');
          return true;
        });
        if (finished) return;
      }
    } catch {
      if (!closed) publish(online() ? 'error' : 'offline');
    }
  }

  function synchronize() {
    if (closed || status === 'conflict') return Promise.resolve();
    network ??= cycle().finally(() => {network = null;});
    return network;
  }

  async function useCloudVersion() {
    if (closed) throw new Error('Рабочая копия аккаунта закрыта.');
    const recovery = raw();
    const downloaded = await api.read(controller.signal);
    await enqueue(async () => {
      if (closed || raw() !== recovery) throw new Error('Дневник изменился. Повтори действие.');
      if (!await replace({...current,base:downloaded,pending:[],recovery})) {
        publish('conflict');
        throw new Error('Рабочая копия изменилась в другой вкладке.');
      }
      publish('synced');
    });
  }

  async function importLocal(source: string) {
    const before = raw();
    return write(importLocalDiary(parseDiary(before),currentRecords(),parseDiary(source)),before).result;
  }

  async function close(eraseSynced = false) {
    closed = true;
    controller.abort();
    await enqueue(async () => {
      if (!eraseSynced) return;
      if (!current.pending.length && !current.recovery) {
        await storage.replace(account, current.generation, null);
        return;
      }
      const dirty = new Set(current.pending.flatMap(patch => patch.records.map(record => record.key)));
      const base = Object.fromEntries(Object.entries(current.base).filter(([key]) => dirty.has(key)));
      await storage.replace(account,current.generation,{...current,generation:current.generation + 1,base});
    });
  }

  if (staged.length) saveStaged();
  return {
    read: raw, write,
    legacyChanges: () => null,
    recoveryCopy: broken => {if (broken !== null) notify(ERROR_EVENT,{raw:broken,message:'Дневник доступен для выгрузки.'});},
    synchronize, useCloudVersion, importLocal, close,
    getStatus: () => syncState,
    subscribe(listener) {listeners.add(listener); return () => {listeners.delete(listener);};},
  };
}
