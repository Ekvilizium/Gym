import { randomUUID } from 'expo-crypto';
import { openDatabaseSync } from 'expo-sqlite';
import { useSyncExternalStore } from 'react';
import { initialProfile, initialSettings, type Profile, type Settings } from '../domain/model';
import { schema } from './schema';

type Bind = string | number | null;
let handle: ReturnType<typeof openDatabaseSync> | undefined;
let accountId: string | null = null;

export function storageScope() { return accountId; }
export function setStorageScope(scope: string | null) {
  if (scope === accountId) return;
  handle?.closeSync();
  handle = undefined;
  accountId = scope;
  changed();
}

function database() {
  if (handle) return handle;
  const db = openDatabaseSync(accountId ? `gym-${encodeURIComponent(accountId)}.sqlite` : 'gym.sqlite');
  try {
    db.execSync('PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL;');
    const version = db.getFirstSync<{ user_version: number }>('PRAGMA user_version')?.user_version;
    if (version === 0) db.withTransactionSync(() => {
      db.execSync(schema);
      db.runSync('INSERT INTO settings VALUES(1,?)', JSON.stringify(initialSettings));
      db.runSync('INSERT INTO profiles VALUES(1,?)', JSON.stringify(initialProfile));
      db.execSync('PRAGMA user_version=1');
    });
    else if (version !== 1) throw new Error('Database schema is newer than this app');
    handle = db;
    return db;
  } catch (error) {
    db.closeSync();
    throw error;
  }
}

export const id = randomUUID;
export const all = <T,>(sql: string, ...values: Bind[]) => database().getAllSync<T>(sql, values);
export const first = <T,>(sql: string, ...values: Bind[]) => database().getFirstSync<T>(sql, values);
export const run = (sql: string, ...values: Bind[]) => database().runSync(sql, values);

let revision = 0;
const listeners = new Set<() => void>();
const subscribe = (callback: () => void) => { listeners.add(callback); return () => { listeners.delete(callback); }; };
export function changed() { revision++; listeners.forEach(listener => listener()); }
export function useRevision() { return useSyncExternalStore(subscribe, () => revision); }
export function transaction<T>(work: () => T): T {
  let value!: T;
  database().withTransactionSync(() => { value = work(); });
  changed();
  return value;
}

function record<T extends object>(table: 'settings' | 'profiles', fallback: T): T {
  const row = first<{ data: string }>(`SELECT data FROM ${table} WHERE id=1`);
  return row ? { ...fallback, ...JSON.parse(row.data) } : fallback;
}

export const settings = () => record('settings', initialSettings);
export const profile = () => record('profiles', initialProfile);
export const saveSettings = (patch: Partial<Settings>) => transaction(() => run('UPDATE settings SET data=? WHERE id=1', JSON.stringify({ ...settings(), ...patch })));
export const saveProfile = (patch: Partial<Profile>) => transaction(() => run('UPDATE profiles SET data=? WHERE id=1', JSON.stringify({ ...profile(), ...patch })));
