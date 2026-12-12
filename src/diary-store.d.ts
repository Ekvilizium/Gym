export const KEY: string;
export const LEGACY_KEY: string;
export const MIGRATION_BACKUP: string;
export const RECOVERY_KEY: string;
export const CHANGE_EVENT: string;
export const ERROR_EVENT: string;

export interface DiaryCommit {
  raw: string;
  result: Promise<boolean>;
}

export interface DiaryStore {
  read(): string | null;
  write(state: object, expected?: string | null): DiaryCommit;
  recoveryCopy(raw: string | null): void;
  legacyChanges(): string | null;
}

export function createDiaryStore(
  storage: Pick<Storage, 'getItem' | 'setItem'> & Partial<Pick<Storage, 'removeItem'>>,
  locks?: LockManager,
  notify?: (type: string, detail?: {raw?: string; message: string}) => void,
  requestPersistence?: () => void,
  archive?: (raw: string) => Promise<void>,
): DiaryStore;
export function diaryStore(): DiaryStore;
export function guestDiaryStore(): DiaryStore;
export function selectDiaryStore(store: DiaryStore | null, previous?: DiaryStore): void;
export function readDiaryRaw(): string | null;
export function writeDiary(state: object, expected?: string | null): DiaryCommit;
