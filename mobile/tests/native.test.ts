import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { completedSets, entryVolume, nextSet, remainingSeconds, suggestedLoad } from '../src/domain/analytics';
import { parseTransfer } from '../src/domain/import';
import { defaultPlan } from '../src/domain/seed';
import type { SessionEntry, SetResult } from '../src/domain/model';
import { schema } from '../src/data/schema';
import { trainingAdvice } from '../src/domain/coach';
import { importPreferences } from '../src/domain/merge';

const result = (id: string, patch: Partial<SetResult> = {}): SetResult => ({ id, kind: 'work', weight: 50, reps: 10, seconds: null, rir: 2, rpe: null, note: '', done: true, ...patch });
const entry = (id: string, sets: SetResult[], mode: SessionEntry['mode'] = 'strength'): SessionEntry => ({ id, name: id, exerciseId: id, mode, target: '8–10', seconds: 30, rest: 90, superset: 'group', sets });

test('workload excludes timed, incomplete and warmup rows', () => {
  const strength = entry('a', [result('work'), result('warmup', { kind: 'warmup' }), result('draft', { done: false })]);
  const cardio = entry('b', [result('timed', { seconds: 100 })], 'cardio');
  assert.equal(entryVolume(strength), 500);
  assert.equal(entryVolume(cardio), 0);
  assert.equal(completedSets({ id: 's', planId: null, dayId: null, title: '', date: '', started: 0, finished: 1, status: 'complete', entries: [strength, cardio] }), 3);
});

test('focus alternates supersets and advances to the next round', () => {
  const a = entry('a', [result('a1'), result('a2', { done: false })]);
  const b = entry('b', [result('b1', { done: false }), result('b2', { done: false })]);
  assert.equal(nextSet([a, b])?.result.id, 'b1');
  b.sets[0].done = true;
  assert.equal(nextSet([a, b], { exerciseId: 'b', set: 0 })?.result.id, 'a2');
});

test('progression holds if repetitions or RIR are low', () => {
  assert.deepEqual(suggestedLoad(entry('x', [result('1'), result('2')])), { weight: 52.5, increase: true });
  assert.deepEqual(suggestedLoad(entry('x', [result('1', { rir: 0 })])), { weight: 50, increase: false });
  assert.equal(suggestedLoad(entry('x', [result('1', { done: false })])), null);
});

test('timer follows its deadline after a paused process', () => {
  assert.equal(remainingSeconds(90000, 30700), 60);
  assert.equal(remainingSeconds(90000, 120000), 0);
});

test('coach reports insufficient data and explains load recommendations', () => {
  assert.match(trainingAdvice([], [], 0).join(' '), /мало записей/);
  const s = { id: 's', planId: null, dayId: null, title: 'День', date: '2026-12-12', started: 0, finished: 1, status: 'complete' as const, entries: [entry('Жим', [result('1'), result('2')])] };
  const report = trainingAdvice([s], [], 1).join(' ');
  assert.match(report, /52.5 кг/);
  assert.match(report, /верхнюю границу повторений/);
});

test('base plan uses distinct ids for exercises on different days', () => {
  const ids = defaultPlan.days.flatMap(day => day.entries.map(item => item.id));
  assert.equal(new Set(ids).size, ids.length);
  assert.equal(defaultPlan.days.length, 3);
});

test('legacy v2 imports inputs and completed sets as a resumable draft', () => {
  const pack = parseTransfer(JSON.stringify({ '2026-12-10|0': { '0-0-w': 55, '0-0-r': 8, '0-0-done': true } }));
  assert.equal(pack.sessions[0].entries[0].sets[0].weight, 55);
  assert.equal(pack.sessions[0].entries[0].sets[0].done, true);
  assert.equal(pack.sessions[0].status, 'paused');
});

test('legacy v3 maps ids, merged photos, settings, food and measurements', () => {
  const date = '2026-12-10';
  const photo = { id: 'p', date, data: 'data:image/png;base64,AAAA' };
  const state = { version: 3, body: [{ date, w: 80 }], rest: 75, nutritionGoals: { k: 2600 },
    plans: [{ id: 'base', name: 'Plan', days: [{ id: 'd0', name: 'Вторник', ex: [{ id: 'e0', name: 'Жим штанги лёжа', sets: 3 }] }] }],
    sessions: { [`${date}|base|d0`]: { date, finished: true, ex: [{ name: 'Жим штанги лёжа', rows: [{ w: 70, r: 8, done: true }] }] } },
    food: [{ id: 'f', date, name: 'Oats', k: 100 }], measurements: [{ date, weight: 81 }], progressPhotos: [photo] };
  const raw = JSON.stringify({ format: 'gym-full-v1', state, photos: [photo] });
  const pack = parseTransfer(raw);
  assert.equal(pack.sessions[0].entries[0].exerciseId, 'Barbell_Bench_Press_-_Medium_Grip');
  assert.equal(pack.photos.length, 1);
  assert.equal(pack.measurements[0].value, 81);
  assert.equal(pack.meals[0].calories, 100);
  assert.equal(pack.settings.calories, 2600);
  assert.deepEqual(parseTransfer(raw), pack);
  assert.deepEqual(parseTransfer(JSON.stringify(pack)), { ...pack, photos: [{ ...photo, measurementId: null }] });
});

test('unsupported and invalid photo files fail before import', () => {
  assert.throws(() => parseTransfer('{"format":"unknown"}'));
  assert.throws(() => parseTransfer('{"format":"gym-photos-v1","photos":[{"id":"a","date":"2026-12-10","data":"file:///private.jpg"}]}'));
});

test('merging a backup leaves changed local preferences intact', () => {
  const defaults = { name: '', water: 0, rest: 90 };
  const local = { name: 'Current', water: 0, rest: 120 };
  const older = { name: 'Old', water: 1600, rest: 80 };
  assert.deepEqual(importPreferences(defaults, local, older, false), { name: 'Current', water: 1600, rest: 120 });
  assert.deepEqual(importPreferences(defaults, local, older, true), older);
});

test('SQLite preserves workout snapshots and allows a single active workout', () => {
  const db = new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys=ON; BEGIN;' + schema + 'PRAGMA user_version=1; COMMIT;');
  db.exec("INSERT INTO plans VALUES('p','Program',0,0); INSERT INTO sessions VALUES('s','p','d','Day','2026-12-12',0,NULL,'active',0); INSERT INTO session_exercises VALUES('e','s','exercise','{}',0); INSERT INTO sets VALUES('r','e',0,'work',70,8,NULL,2,NULL,'',1); INSERT INTO timers VALUES(1,'s',20000);");
  assert.throws(() => db.exec("INSERT INTO sessions VALUES('other',NULL,NULL,'Other','2026-12-12',0,NULL,'active',0)"));
  db.exec("UPDATE plans SET name='Changed' WHERE id='p'; DELETE FROM plans WHERE id='p';");
  assert.equal(db.prepare('SELECT title FROM sessions WHERE id=?').get('s')?.title, 'Day');
  assert.equal(db.prepare('SELECT weight FROM sets').get()?.weight, 70);
  db.exec("DELETE FROM sessions WHERE id='s'");
  assert.equal(db.prepare('SELECT COUNT(*) AS count FROM timers').get()?.count, 0);
  assert.equal(db.prepare('PRAGMA user_version').get()?.user_version, 1);
  db.close();
});
