import { it, expect } from 'vitest';
import { remaining, timerKey } from './rest';
import {
  choose,
  prepare,
  phase,
  advice,
  replaceMove,
  shorten,
  work,
  alternatives,
  baseGym,
  identity,
  type Session,
  type Diary,
} from './training';
import { diaryFrom, makePatch, applyPatch } from './cloud/model';
import { parseBackup } from './diary-format.js';
const bench = { id: 'bench', name: 'Жим штанги лёжа', sets: 3, reps: '8–12' };
const plan = {
  id: 'p',
  name: 'Верх',
  days: [
    { id: 'a', name: 'Жим', weekday: 2, ex: [bench] },
    { id: 'b', name: 'Спина', weekday: 4, ex: [bench] },
  ],
};
const s: Session = { date: '2026-12-15', day: 'a', plan: 'p', name: 'Жим', finished: true, ex: prepare([bench]) };
const d: Diary = { plans: [plan], active: 'p', sessions: { '2026-12-15|p|a': s } };
it('recomputes remaining time without ticks', () => {
  expect([0, 15000, 89999, 90001, 3600000].map((ms) => remaining(90000, ms))).toEqual([90, 75, 1, 0, 0]);
  expect(timerKey('a', 'one')).not.toBe(timerKey('b', 'one'));
  expect(timerKey('a', 'one')).not.toBe(timerKey('a', 'two'));
});
it('picks explicit weekday even after rename and supports circular progression', () => {
  expect(choose(plan, '2026-12-17', d)?.id).toBe('b');
  expect(choose(plan, '2026-12-16', { ...d, training: { mode: 'cycle' } })?.id).toBe('b');
  expect(choose(plan, '2026-12-22', { ...d, training: { mode: 'adaptive' } })?.id).toBe('b');
});
it('calendar overrides the automatic order', () => {
  expect(
    choose(plan, '2026-12-17', { ...d, training: { calendar: { '2026-12-17': [{ plan: 'p', day: 'a' }] } } })?.id,
  ).toBe('a');
});
it('keeps required movements and paired exercises together', () => {
  const pair = [
    { ...bench, superset: 's' },
    { ...bench, id: 'pair', superset: 's' },
  ];
  const mandatory = { ...bench, id: 'core', required: true };
  expect(shorten([...pair, mandatory], 12)).toEqual([mandatory]);
  expect(shorten(pair, 5)).toEqual(pair);
});
it('preserves completed sets under the original name on substitution', () => {
  const list = structuredClone(s.ex);
  list[0].rows[0] = { done: true, w: 60, r: 8 };
  replaceMove(list, 0, 'Жим гантелей');
  expect(list[0].rows).toEqual([{ done: true, w: 60, r: 8 }]);
  expect(list[0].name).toBe(bench.name);
  expect(list[1].rows).toHaveLength(2);
});
it('cycles work volume independently of warm-up sets', () => {
  const week = phase({ start: '2026-12-01', cycle: 'База 100%\nЛегко 50%' }, '2026-12-23');
  const [ex] = prepare([{ ...bench, sets: 4, warmups: 1 }], week);
  expect(ex.rows.length).toBe(3);
  expect(work({ ...ex.rows[0], done: true })).toBe(false);
});
it('uses exercise increments, respects reserve and disabling advice', () => {
  const e = { ...bench, rows: [{ done: true, w: 50, r: 12, rir: 1 }] };
  expect(advice(e, { steps: { [identity(e.name)]: 1.25 } })?.weight).toBe(51.25);
  expect(advice(e, {}, { reserve: 2 })?.weight).toBe(50);
  expect(advice(e, { auto: false })).toBeNull();
});
it('filters excluded movements even when configured as a preferred alternative', () => {
  expect(
    alternatives(
      { ...bench, alternate: 'Становая тяга' },
      ['Становая тяга'],
      { gyms: [{ ...baseGym(), excluded: 'становая' }] },
      [],
    ),
  ).toEqual([]);
});
it('round trips a repeated workout and training settings through sync and backup', () => {
  const session = { ...s, day: 'run-1', source: 'a' };
  const after = {
    ...diaryFrom({}),
    ...d,
    sessions: { ...d.sessions, '2026-12-15|p|run-1': session },
    training: { goal: 3 },
  };
  const patch = makePatch(diaryFrom({}), after, {}, 'change');
  const restored = diaryFrom(applyPatch({}, patch));
  expect(restored.training).toEqual({ goal: 3 });
  expect(parseBackup(JSON.stringify(restored), plan).state?.sessions).toEqual(after.sessions);
});
