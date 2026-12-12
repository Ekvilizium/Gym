import { completedSets, isTimed, nextSet } from '../domain/analytics';
import { localDate, type Day, type Entry, type Plan, type Session, type SessionEntry, type SetResult } from '../domain/model';
import { all, first, id, run, transaction } from './db';
import { defaultPlan } from '../domain/seed';

type StoredPlan = { id: string; name: string; archived: number };
type StoredDay = Omit<Day, 'entries'>;
type StoredEntry = { id: string; data: string };
type StoredSession = Omit<Session, 'entries' | 'planId' | 'dayId'> & { plan_id: string | null; day_id: string | null };
type StoredSet = Omit<SetResult, 'done'> & { done: 0 | 1 };
const decode = <T,>(row: StoredEntry): T => ({ ...JSON.parse(row.data), id: row.id });
const numeric = (v: number | null, max: number) => v === null || (Number.isFinite(v) && v >= 0 && v <= max);

export function plans(): Plan[] {
  const stored = all<StoredPlan>('SELECT id,name,archived FROM plans ORDER BY archived,name');
  return stored.map(plan => ({
    ...plan, archived: !!plan.archived,
    days: all<StoredDay>('SELECT id,name,weekday FROM plan_days WHERE plan_id=? ORDER BY position', plan.id)
      .map(day => ({ ...day, entries: all<StoredEntry>('SELECT id,data FROM plan_exercises WHERE day_id=? ORDER BY position', day.id).map(decode<Entry>) })),
  }));
}

export function writePlan(plan: Plan) {
  run('INSERT INTO plans(id,name,archived,updated) VALUES(?,?,?,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name,archived=excluded.archived,updated=excluded.updated', plan.id, plan.name, +plan.archived, Date.now());
  run('DELETE FROM plan_days WHERE plan_id=?', plan.id);
  plan.days.forEach((day, i) => {
    run('INSERT INTO plan_days VALUES(?,?,?,?,?)', day.id, plan.id, day.name, day.weekday, i);
    day.entries.forEach((entry, j) => run('INSERT INTO plan_exercises VALUES(?,?,?,?,?)', entry.id, day.id, entry.exerciseId, JSON.stringify(entry), j));
  });
}

export function seedPlans() {
  if (first('SELECT id FROM plans LIMIT 1')) return;
  transaction(() => writePlan(defaultPlan));
}

export const savePlan = (plan: Plan) => transaction(() => writePlan(plan));
export function copyPlan(plan: Plan): Plan {
  return { ...plan, id: id(), archived: false, name: `${plan.name} · копия`, days: plan.days.map(day => {
    const groups = new Map<string, string>();
    return { ...day, id: id(), entries: day.entries.map(entry => {
      if (entry.superset && !groups.has(entry.superset)) groups.set(entry.superset, id());
      return { ...entry, id: id(), superset: entry.superset ? groups.get(entry.superset)! : null };
    }) };
  }) };
}

function entryFrom(row: StoredEntry): SessionEntry {
  const sets = all<StoredSet>('SELECT id,kind,weight,reps,seconds,rir,rpe,note,done FROM sets WHERE entry_id=? ORDER BY position', row.id);
  return { ...decode<Omit<SessionEntry, 'sets'>>(row), sets: sets.map(s => ({ ...s, done: !!s.done })) };
}

function fromRow(row: StoredSession): Session {
  const entries = all<StoredEntry>('SELECT id,data FROM session_exercises WHERE session_id=? ORDER BY position', row.id).map(entryFrom);
  const { plan_id, day_id, ...rest } = row;
  return { ...rest, planId: plan_id, dayId: day_id, entries };
}

export function getSession(sessionId: string) {
  const row = first<StoredSession>('SELECT * FROM sessions WHERE id=?', sessionId);
  return row ? fromRow(row) : null;
}

export function activeSession() {
  const row = first<StoredSession>("SELECT * FROM sessions WHERE status='active'");
  return row ? fromRow(row) : null;
}

export function sessionHistory(start: string, end: string, limit = 200, plan?: string) {
  return all<StoredSession>("SELECT * FROM sessions WHERE status='complete' AND date BETWEEN ? AND ? AND (? IS NULL OR plan_id=?) ORDER BY date DESC,started DESC LIMIT ?", start, end, plan ?? null, plan ?? null, limit).map(fromRow);
}

export const pausedSessions = () => all<StoredSession>("SELECT * FROM sessions WHERE status='paused' ORDER BY date DESC LIMIT 40");

export function previousEntries(exerciseId: string, exclude = '', limit = 12) {
  return all<StoredEntry & { date: string }>("SELECT e.id,e.data,s.date FROM session_exercises e JOIN sessions s ON s.id=e.session_id WHERE e.exercise_id=? AND s.status='complete' AND s.id<>? ORDER BY s.date DESC,s.started DESC LIMIT ?", exerciseId, exclude, limit).map(row => ({ ...entryFrom(row), date: row.date }));
}

const blankSet = (): SetResult => ({ id: id(), kind: 'work', weight: null, reps: null, seconds: null, rir: null, rpe: null, note: '', done: false });
function putSet(entry: string, position: number, set: SetResult) {
  run('INSERT INTO sets VALUES(?,?,?,?,?,?,?,?,?,?,?)', set.id, entry, position, set.kind, set.weight, set.reps, set.seconds, set.rir, set.rpe, set.note, +set.done);
}

function putEntry(session: string, position: number, entry: SessionEntry) {
  const { sets, ...details } = entry;
  run('INSERT INTO session_exercises VALUES(?,?,?,?,?)', entry.id, session, entry.exerciseId, JSON.stringify(details), position);
  sets.forEach((set, index) => putSet(entry.id, index, set));
}

export function writeSession(session: Session) {
  run('INSERT INTO sessions VALUES(?,?,?,?,?,?,?,?,?)', session.id, session.planId, session.dayId, session.title, session.date, session.started, session.finished, session.status, Date.now());
  session.entries.forEach((entry, index) => putEntry(session.id, index, entry));
}

export function startSession(plan?: Plan, day?: Day) {
  return transaction(() => {
    const active = activeSession();
    if (active) return active.id;
    const session: Session = { id: id(), date: localDate(), planId: plan?.id ?? null, dayId: day?.id ?? null, title: day?.name ?? 'Свободная тренировка', started: Date.now(), finished: null, status: 'active', entries: (day?.entries ?? []).map(({ count, ...entry }) => ({ ...entry, id: id(), sets: Array.from({ length: count }, blankSet) })) };
    writeSession(session);
    return session.id;
  });
}

function requireActive(session: string) {
  const current = activeSession();
  if (!current || current.id !== session) throw new Error('There is no active workout');
  return current;
}

export function addEntry(session: string, entry: Entry) {
  transaction(() => {
    const current = requireActive(session);
    const { count, ...details } = entry;
    const position = first<{ position: number }>('SELECT COALESCE(MAX(position),-1)+1 AS position FROM session_exercises WHERE session_id=?', session)!.position;
    putEntry(session, position, { ...details, id: id(), sets: Array.from({ length: count }, blankSet) });
    run('UPDATE sessions SET updated=? WHERE id=?', Date.now(), current.id);
  });
}

export function patchEntry(entry: SessionEntry, patch: Partial<Omit<SessionEntry, 'id' | 'sets'>>) {
  transaction(() => {
    const { sets, ...details } = entry;
    run("UPDATE session_exercises SET exercise_id=?,data=? WHERE id=? AND session_id IN (SELECT id FROM sessions WHERE status='active')", patch.exerciseId ?? entry.exerciseId, JSON.stringify({ ...details, ...patch }), entry.id);
  });
}

export const removeEntry = (entry: string) => transaction(() => run("DELETE FROM session_exercises WHERE id=? AND session_id IN (SELECT id FROM sessions WHERE status='active')", entry));
export function shiftEntry(session: Session, index: number, offset: number) {
  const neighbour = session.entries[index + offset];
  if (!neighbour) return;
  const ordered = [...session.entries];
  [ordered[index], ordered[index + offset]] = [neighbour, ordered[index]];
  transaction(() => {
    requireActive(session.id);
    ordered.forEach((entry, i) => run('UPDATE session_exercises SET position=? WHERE id=?', i, entry.id));
  });
}

export function addSet(entry: string) {
  transaction(() => {
    if (!activeSession()?.entries.some(item => item.id === entry)) return;
    const next = first<{ position: number }>('SELECT COALESCE(MAX(position),-1)+1 AS position FROM sets WHERE entry_id=?', entry)!.position;
    putSet(entry, next, blankSet());
  });
}

export const removeSet = (set: string) => transaction(() => run("DELETE FROM sets WHERE id=? AND entry_id IN (SELECT e.id FROM session_exercises e JOIN sessions s ON s.id=e.session_id WHERE s.status='active')", set));

function writeSet(set: SetResult) {
  run('UPDATE sets SET kind=?,weight=?,reps=?,seconds=?,rir=?,rpe=?,note=?,done=? WHERE id=?', set.kind, set.weight, set.reps, set.seconds, set.rir, set.rpe, set.note, +set.done, set.id);
}

export const timer = () => first<{ session_id: string; ends: number }>('SELECT session_id,ends FROM timers WHERE id=1');
function writeTimer(session: string, end: number) {
  if (end > Date.now()) run('INSERT OR REPLACE INTO timers VALUES(1,?,?)', session, end);
  else run('DELETE FROM timers WHERE session_id=?', session);
}

export const saveTimer = (session: string, end: number) => transaction(() => { requireActive(session); writeTimer(session, end); });

export function saveSet(sessionId: string, entryId: string, set: SetResult, completed = false) {
  return transaction(() => {
    const session = requireActive(sessionId);
    const entry = session.entries.find(entry => entry.id === entryId);
    const index = entry?.sets.findIndex(item => item.id === set.id) ?? -1;
    if (!entry || index < 0) throw new Error('The set no longer exists');
    const previous = entry.sets[index];
    if (!numeric(set.weight, 2000) || !numeric(set.reps, 10000) || !numeric(set.seconds, 86400) || !numeric(set.rir, 10) || !numeric(set.rpe, 10)) throw new Error('Check the entered result');
    if (completed && (isTimed(entry.mode) ? !set.seconds : !set.reps || (entry.mode === 'strength' && set.weight === null))) throw new Error('Enter the set result');
    const result = { ...set, done: completed || set.done };
    writeSet(result);
    entry.sets[index] = result;
    run('UPDATE sessions SET updated=? WHERE id=?', Date.now(), sessionId);
    const next = nextSet(session.entries, { exerciseId: entryId, set: index });
    const nextEntry = session.entries.find(item => item.id === next?.exerciseId);
    const sameRound = entry.superset && entry.superset === nextEntry?.superset && index === next?.set;
    if (completed && !previous.done) writeTimer(sessionId, !sameRound && entry.rest > 0 && next ? Date.now() + entry.rest * 1000 : 0);
    return { previous, next };
  });
}

export function changeSession(sessionId: string, action: 'complete' | 'resume' | 'pause' | 'discard') {
  transaction(() => {
    const session = getSession(sessionId);
    if (!session) return;
    if (action === 'resume') {
      if (activeSession() && activeSession()?.id !== sessionId) throw new Error('Finish or pause the current workout first');
      run("UPDATE sessions SET status='active',finished=NULL,updated=? WHERE id=?", Date.now(), sessionId);
    } else if (action === 'discard') {
      if (session.status !== 'complete') run('DELETE FROM sessions WHERE id=?', sessionId);
    } else if (action === 'pause') {
      run("UPDATE sessions SET status='paused',updated=? WHERE id=? AND status='active'", Date.now(), sessionId);
      writeTimer(sessionId, 0);
    } else if (session.status !== 'complete') {
      if (!completedSets(session)) throw new Error('Complete at least one set');
      run("UPDATE sessions SET status='complete',finished=?,updated=? WHERE id=?", Date.now(), Date.now(), sessionId);
      writeTimer(sessionId, 0);
    }
  });
}
