import { CryptoDigestAlgorithm, digestStringAsync } from 'expo-crypto';
import { exportDiary, importDiary } from '../data/transfer';
import { first, run, storageScope } from '../data/db';
import { parseTransfer } from '../domain/import';
import { cloud } from './auth';

type Stamp = { revision: number; hash: string; time: string };
type Report = 'ok' | 'conflict' | 'offline' | 'none';
let pending: Promise<Report> | undefined;
let visible: Report = 'none';
const watchers = new Set<(report: Report) => void>();
export function watchSync(watch: (report: Report) => void) { watchers.add(watch); watch(visible); return () => { watchers.delete(watch); }; }
const show = (state: Report) => { visible = state; watchers.forEach(watch => watch(state)); return state; };
const get = (key: string) => first<{ value: string }>('SELECT value FROM sync_state WHERE key=?', key)?.value;
const put = (key: string, value: string) => run('INSERT OR REPLACE INTO sync_state VALUES(?,?)', key, value);
export const syncEnabled = () => get('enabled') === '1';
export const enableSync = (value: boolean) => put('enabled', value ? '1' : '0');
export const syncStamp = (): Stamp | null => { const raw = get('stamp'); return raw ? JSON.parse(raw) as Stamp : null; };
const stamp = (revision: number, hash: string, time = new Date().toISOString()) => put('stamp', JSON.stringify({ revision, hash, time }));
const hashed = (value: unknown) => digestStringAsync(CryptoDigestAlgorithm.SHA256, JSON.stringify(value));

export function synchronize(user: string, choice?: 'device' | 'cloud') {
  if (!cloud || storageScope() !== user) return Promise.resolve<Report>('none');
  if (pending) return pending;
  const api = cloud;
  const current = () => storageScope() === user;
  pending = (async (): Promise<Report> => {
    try {
      const baseline = syncStamp();
      const diary = await exportDiary(false);
      const hash = await hashed(diary);
      const { data: remote, error } = await api.from('gym_native_snapshots').select('payload,revision,updated_at').eq('user_id', user).maybeSingle();
      if (error) throw error;
      if (!current()) return 'none';
      if (choice === 'cloud') {
        if (!remote) return show('none');
        const latest = parseTransfer(JSON.stringify(remote.payload));
        latest.photos = [];
        const before = await hashed(await exportDiary(false));
        if (!current() || before !== hash) return show('conflict');
        await importDiary(latest, true, true, current);
        const installed = await hashed(await exportDiary(false));
        if (current()) stamp(remote.revision, installed, remote.updated_at);
        return show('ok');
      }
      if (remote && remote.revision !== baseline?.revision && choice !== 'device') return show('conflict');
      if (remote && baseline?.hash === hash && choice !== 'device') return show('ok');
      const { data: revision, error: writeError } = await api.rpc('gym_save_native_snapshot', { expected_user: user, expected_revision: remote?.revision ?? 0, snapshot: diary });
      if (writeError) throw writeError;
      if (!current()) return 'none';
      if (revision === null) return show('conflict');
      stamp(Number(revision), hash);
      return show('ok');
    } catch { return current() ? show('offline') : 'none'; }
  })().finally(() => { pending = undefined; });
  return pending;
}
