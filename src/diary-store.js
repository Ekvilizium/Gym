import { GymMedia } from './diary-media.js';

// The original key remains readable for migration, even if an old tab is still open.
export const LEGACY_KEY = 'gym-product-v3';
export const KEY = 'gym-product-v3-protected';
export const MIGRATION_BACKUP = 'gym-product-v3-before-protection';
export const RECOVERY_KEY = 'gym-product-v3-recovery';
const MIGRATION_MARKER = 'gym-product-v3-migration-marker';
export const CHANGE_EVENT = 'gym-diary-change';
export const ERROR_EVENT = 'gym-diary-error';

function revision(raw) {
  try {
    const number = JSON.parse(raw)?.revision;
    return Number.isSafeInteger(number) && number >= 0 ? number : 0;
  } catch {
    return 0;
  }
}

function fingerprint(raw) {
  if (raw === null) return null;
  let hash = 2166136261;
  for (let i = 0; i < raw.length; i++) hash = Math.imul(hash ^ raw.charCodeAt(i), 16777619);
  return raw.length + ':' + (hash >>> 0);
}

export function createDiaryStore(storage, locks, notify = () => {}, requestPersistence = () => {}, archive) {
  const jobs = [];
  let persistenceRequested = false;
  let running = false;

  function durableRaw() {
    return storage.getItem(KEY) ?? storage.getItem(LEGACY_KEY);
  }

  function read() {
    return jobs.at(-1)?.next ?? durableRaw();
  }

  function recoveryCopy(raw) {
    if (raw === null) return;
    try { storage.setItem(RECOVERY_KEY, raw); } catch { /* The original value is still available. */ }
  }

  function commit(job) {
    if (durableRaw() !== job.expected) throw new Error('Diary changed in another tab');
    storage.setItem(KEY, job.next);
    if (!persistenceRequested) {
      persistenceRequested = true;
      try { requestPersistence(); } catch { /* The write itself has succeeded. */ }
    }
  }

  async function persist(job) {
    if (durableRaw() !== job.expected) throw new Error('Diary changed in another tab');
    const first = storage.getItem(KEY) === null && job.expected !== null;
    try {
      if (first && storage.getItem(MIGRATION_BACKUP) === null && storage.getItem(MIGRATION_MARKER) === null) {
        storage.setItem(MIGRATION_BACKUP, job.expected);
      }
      commit(job);
    } catch (error) {
      if (!first || !archive || error?.name !== 'QuotaExceededError') throw error;
      await archive(job.expected);
      if (durableRaw() !== job.expected) throw new Error('Diary changed during migration');
      storage.removeItem(MIGRATION_BACKUP);
      storage.setItem(MIGRATION_MARKER, fingerprint(job.expected));
      commit(job);
    }
  }

  function rejectJobs(error) {
    const unsaved = jobs.at(-1)?.next;
    for (const job of jobs.splice(0)) job.resolve(false);
    notify(ERROR_EVENT, { raw: unsaved, message: String(error) });
  }

  async function drain() {
    running = true;
    try {
      while (jobs.length) {
        const job = jobs[0];
        if (locks) await locks.request(KEY, () => persist(job));
        else await persist(job);
        jobs.shift();
        job.resolve(true);
      }
    } catch (error) {
      rejectJobs(error);
    } finally {
      running = false;
      notify(CHANGE_EVENT);
    }
  }

  function write(state, expected = read()) {
    const next = JSON.stringify({ ...state, revision: revision(expected) + 1 });
    if (read() !== expected) {
      notify(ERROR_EVENT, { raw: next, message: 'Diary changed in another tab' });
      throw new Error('Diary changed in another tab');
    }
    let resolve;
    const result = new Promise(complete => { resolve = complete; });
    jobs.push({ expected, next, resolve });
    if (!running) void drain();
    return { raw: next, result };
  }

  function legacyChanges() {
    const current = storage.getItem(LEGACY_KEY);
    const marker = storage.getItem(MIGRATION_MARKER);
    const changed = marker ? fingerprint(current) !== marker : current !== storage.getItem(MIGRATION_BACKUP);
    return storage.getItem(KEY) !== null && changed ? current : null;
  }

  return { read, write, recoveryCopy, legacyChanges };
}

let browserStore;
let accountStore;
export function guestDiaryStore() {
  browserStore ??= createDiaryStore(
    window.localStorage,
    navigator.locks,
    (type, detail) => window.dispatchEvent(new CustomEvent(type, { detail })),
    () => { void navigator.storage?.persist?.().catch(() => {}); },
    GymMedia.saveMigration,
  );
  return browserStore;
}

export function selectDiaryStore(store, previous) {
  if (previous && accountStore !== previous) return;
  accountStore = store;
  window.dispatchEvent(new CustomEvent(CHANGE_EVENT));
}

export function diaryStore() {
  return accountStore ?? guestDiaryStore();
}

export function readDiaryRaw() {
  return diaryStore().read();
}

export function writeDiary(state, expected) {
  return diaryStore().write(state, expected);
}
