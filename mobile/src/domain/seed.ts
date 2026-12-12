import { exerciseId } from './catalog';
import { modeOf } from '../../../src/exerciseMode';
import raw from './default-plan.json';
import type { Plan } from './model';

export const defaultPlan: Plan = {
  id: 'base', name: 'Верх A / Верх B / Ноги', archived: false,
  days: raw.map((day, index) => ({ ...day, weekday: [2, 4, 6][index], entries: day.entries.map(entry => ({
    ...entry, id: `${day.id}:${entry.id}`, exerciseId: exerciseId(entry.name), rest: 90, seconds: 30, superset: null,
    mode: modeOf({ name: entry.name, reps: entry.target }),
  })) })),
};
