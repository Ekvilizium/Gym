import { describe, expect, it } from 'vitest';
import { defaultPlan } from './bootstrap';
import { parseBackup } from './diary-format.js';
import { createDiaryStore, KEY, LEGACY_KEY, MIGRATION_BACKUP, RECOVERY_KEY } from './diary-store.js';

const diary = {version: 3, plans: [defaultPlan], active: 'base', body: [], sessions: {}, rest: 90};
function storage() {
  const values = new Map<string,string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string,value: string) => { values.set(key,value); },
    removeItem: (key: string) => { values.delete(key); },
  };
}

describe('protected diary', () => {
  it('copies exact source bytes and isolates a subsequent write by a previous version', async () => {
    const data = storage();
    const original = JSON.stringify(diary,null,2);
    data.setItem(LEGACY_KEY, original);
    const store = createDiaryStore(data);
    expect(await store.write({...diary,rest: 120}, original).result).toBe(true);
    expect(data.getItem(MIGRATION_BACKUP)).toBe(original);
    data.setItem(LEGACY_KEY, JSON.stringify({...diary,rest: 150}));
    expect(JSON.parse(store.read()!)).toMatchObject({rest: 120, revision: 1});
    expect(JSON.parse(store.legacyChanges()!)).toMatchObject({rest: 150});
  });

  it('rejects an old snapshot and increments the revision with subsequent writes', async () => {
    const data = storage();
    const first = createDiaryStore(data);
    const second = createDiaryStore(data);
    const previous = first.read();
    expect(await first.write({...diary,rest: 80}, previous).result).toBe(true);
    expect(() => second.write({...diary,rest: 75}, previous)).toThrow();
    expect(await second.write({...diary,rest: 70}).result).toBe(true);
    expect(JSON.parse(data.getItem(KEY)!)).toMatchObject({rest: 70, revision: 2});
  });

  it('keeps unreadable data byte for byte', () => {
    const data = storage();
    const broken = '{ unreadable';
    data.setItem(KEY, broken);
    createDiaryStore(data).recoveryCopy(broken);
    expect(data.getItem(KEY)).toBe(broken);
    expect(data.getItem(RECOVERY_KEY)).toBe(broken);
  });

  it('archives original bytes in IndexedDB format when the local backup hits the quota', async () => {
    const data = storage();
    const original = JSON.stringify(diary,null,2);
    data.setItem(LEGACY_KEY, original);
    const setItem = data.setItem;
    data.setItem = (key,value) => {
      if (key === MIGRATION_BACKUP) throw new DOMException('Full','QuotaExceededError');
      setItem(key,value);
    };
    let archived = '';
    const store = createDiaryStore(data,undefined,undefined,undefined,async raw => {archived=raw});
    expect(await store.write({...diary,rest:80},original).result).toBe(true);
    expect(archived).toBe(original);
    expect(store.legacyChanges()).toBeNull();
    expect(JSON.parse(data.getItem(KEY)!)).toMatchObject({rest:80,revision:1});
  });
});

describe('backup validation', () => {
  it('rejects untyped nutrition values and preserves normalized values', () => {
    expect(() => parseBackup(JSON.stringify({...diary,nutritionGoals:{k:'не число'}}), defaultPlan)).toThrow();
    expect(parseBackup(JSON.stringify({...diary,nutritionGoals:{k:'2400,5'}}), defaultPlan).state)
      .toMatchObject({nutritionGoals:{k:2400.5}});
  });

  it('reads a v2 backup without discarding approach rows', () => {
    const raw = JSON.stringify({'2026-12-12|0':{'0-0-w':'55','0-0-r':'8','0-0-done':true}});
    const sessions = parseBackup(raw,defaultPlan).state?.sessions as Record<string,{ex: {rows: unknown[]}[]}>;
    expect(sessions['2026-12-12|base|d0'].ex[0].rows[0]).toMatchObject({w:55,r:8,done:true});
  });
});
