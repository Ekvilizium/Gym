import type { Session, SessionEntry, SetResult } from './model';

export const isTimed = (mode: SessionEntry['mode']) => mode === 'time' || mode === 'cardio' || mode === 'interval';
export const workSets = (entry: SessionEntry) => entry.sets.filter(set => set.done && set.kind !== 'warmup');
export const entryVolume = (entry: SessionEntry) => isTimed(entry.mode) ? 0 : workSets(entry).reduce((sum, set) => sum + (set.weight ?? 0) * (set.reps ?? 0), 0);
export const sessionVolume = (session: Session) => session.entries.reduce((sum, entry) => sum + entryVolume(entry), 0);
export const completedSets = (session: Session) => session.entries.reduce((sum, entry) => sum + entry.sets.filter(set => set.done).length, 0);

export function nextSet(entries: SessionEntry[], after?: { exerciseId: string; set: number }) {
  const seen = new Set<string>();
  const order: { exerciseId: string; set: number; result: SetResult }[] = [];
  for (const entry of entries) {
    if (entry.superset && seen.has(entry.superset)) continue;
    const group = entry.superset ? entries.filter(other => other.superset === entry.superset) : [entry];
    if (entry.superset) seen.add(entry.superset);
    const rounds = Math.max(...group.map(other => other.sets.length));
    for (let set = 0; set < rounds; set++) {
      for (const other of group) {
        const result = other.sets[set];
        if (result) order.push({ exerciseId: other.id, set, result });
      }
    }
  }
  const cursor = after ? order.findIndex(item => item.exerciseId === after.exerciseId && item.set === after.set) + 1 : 0;
  return [...order.slice(cursor), ...order.slice(0, cursor)].find(item => !item.result.done);
}

export function suggestedLoad(entry: SessionEntry, increment = 2.5) {
  const sets = entry.sets.filter(set => set.kind === 'work');
  const ceiling = Number(entry.target.match(/\d+/g)?.at(-1));
  if (isTimed(entry.mode) || !sets.length || !ceiling || increment <= 0) return null;
  const weight = sets[0].weight;
  if (!weight || sets.some(set => !set.done || set.weight !== weight || !set.reps)) return null;
  const increase = sets.every(set => (set.reps ?? 0) >= ceiling && (set.rir ?? (set.rpe === null ? 1 : 10 - set.rpe)) >= 1);
  return { weight: increase ? Math.round((weight + increment) * 100) / 100 : weight, increase };
}

export const remainingSeconds = (end: number, now: number) => Math.max(0, Math.ceil((end - now) / 1000));
