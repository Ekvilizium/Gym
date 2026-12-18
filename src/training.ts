import { lookup } from './exerciseDatabase';
import { classify, muscleInfo } from './exerciseCatalog';
import { modeOf, defaults, timed, type Mode } from './exerciseMode';
import { readDiaryRaw, writeDiary } from './diary-store.js';
import { today } from './workout-context';
import { suggest, type SetRow } from './engine';

export type Row = SetRow & {
  seconds?: number;
  distance?: number;
  resistance?: number;
  incline?: number;
  pulse?: number;
  logged?: number;
};
export type Prescription = {
  priority?: number;
  required?: boolean;
  target?: number;
  reserve?: number;
  rest?: number;
  warmups?: number;
  alternate?: string;
  strategy?: string;
  step?: number;
  movementId?: string;
};
export type Move = Prescription & {
  id: string;
  name: string;
  sets: number;
  reps: string;
  mode?: Mode;
  seconds?: number;
  superset?: string;
};
export type Day = { id: string; name: string; focus?: string; weekday?: number; ex: Move[] };
export type Plan = { id: string; name: string; days: Day[]; revision?: number };
export type Session = {
  date: string;
  plan: string;
  day: string;
  name: string;
  source?: string;
  finished: boolean;
  startedAt?: number;
  endedAt?: number;
  ex: (Move & { rows: Row[] })[];
  gym?: string;
  phase?: string;
};
export type Gym = {
  name: string;
  bar: number;
  plates: number[];
  equipment: string[];
  excluded: string;
  step: number;
  max: number;
  machines: Record<string, string>;
};
export type Training = {
  custom?: import('./exerciseDatabase').CatalogItem[];
  signal?: boolean;
  mode?: string;
  goal?: number;
  gyms?: Gym[];
  gym?: number;
  steps?: Record<string, number>;
  auto?: boolean;
  calendar?: Record<string, { plan: string; day: string }[]>;
  check?: Record<string, number[]>;
  cycle?: string;
  start?: string;
  versions?: Plan[];
  trash?: Record<string, Session>;
  aliases?: Record<string, string>;
};
export type Diary = { plans: Plan[]; active: string; sessions: Record<string, Session>; training?: Training };
export const diary = (): Diary => JSON.parse(readDiaryRaw() || '{"sessions":{},"plans":[]}');
export const settings = () => diary().training || {};
export const baseGym = (): Gym => ({
  name: 'Основной зал',
  bar: 20,
  plates: [25, 20, 15, 10, 5, 2.5, 1.25],
  equipment: [],
  excluded: '',
  step: 1,
  max: 50,
  machines: {},
});
export const gym = (cfg: Training) => cfg.gyms?.[cfg.gym || 0] || baseGym();
export async function update(fn: (t: Training, d: Diary) => void) {
  const raw = readDiaryRaw();
  try {
    const d = JSON.parse(raw || 'null') as Diary;
    fn((d.training ??= {}), d);
    if (!(await writeDiary(d, raw).result)) throw Error();
    return true;
  } catch {
    window.alert('Не удалось сохранить изменения. Обнови дневник и повтори.');
    return false;
  }
}
export const shift = (date: string, n: number) =>
  new Date(Date.parse(date) + n * 86400000).toISOString().slice(0, 10);
export const names = ['Воскресенье', 'Понедельник', 'Вторник', 'Среда', 'Четверг', 'Пятница', 'Суббота'];
export const weekday = (d: { name: string; weekday?: number }) =>
  d.weekday ?? names.findIndex((n) => d.name.toLowerCase().startsWith(n.toLowerCase()));
export const identity = (name: string) =>
  lookup(name)?.id || 'custom:' + name.trim().toLowerCase().replaceAll('ё', 'е');
export const work = (r: SetRow) => r.done && (!r.kind || r.kind === 'work');
export const minutes = (s: Session) =>
  s.endedAt && s.startedAt ? Math.max(0, Math.round((s.endedAt - s.startedAt) / 60000)) : 0;
export function stepFor(name: string, t: Training, ex?: Prescription) {
  return (
    t.steps?.[identity(name)] ||
    ex?.step ||
    (lookup(name)?.equipment === 'dumbbell' || /гантел|молотк/i.test(name) ? gym(t).step : 2.5)
  );
}
export function advice(e: Move & { rows: Row[] }, t: Training, config: Prescription = e) {
  if (t.auto === false || config.strategy === 'manual' || timed(e)) return null;
  const next = suggest({ ...e, reps: e.reps || '' }, stepFor(e.name, t, config));
  if (!next) return null;
  const increase =
    next.increase &&
    config.strategy !== 'reps' &&
    e.rows
      .filter(work)
      .every((r) => !config.reserve || (r.rir !== undefined && r.rir !== '' && Number(r.rir) >= config.reserve!));
  return increase &&
    (!(lookup(e.name)?.equipment === 'dumbbell' || /гантел/i.test(e.name)) || next.weight <= gym(t).max)
    ? next
    : { increase: false, weight: Number(e.rows.find(work)?.w) };
}
export function choose(plan: Plan, date: string, d: Diary) {
  const cfg = d.training || {},
    days = plan.days;
  const history = Object.values(d.sessions)
    .filter((s) => s.finished && s.plan === plan.id && s.date <= date)
    .sort((a, b) => b.date.localeCompare(a.date) || (b.endedAt || 0) - (a.endedAt || 0));
  const completed = (id: string, from: string) =>
    history.some((s) => (s.source || s.day) === id && s.date >= from);
  const planned = cfg.calendar?.[date]?.find((x) => x.plan === plan.id && !completed(x.day, date));
  if (planned && days.some((day) => day.id === planned.day)) return days.find((day) => day.id === planned.day);
  const last = history[0];
  const cycle = days[(days.findIndex((day) => day.id === (last?.source || last?.day)) + 1) % days.length];
  if (cfg.mode === 'cycle') return cycle;
  const n = new Date(date).getUTCDay();
  const scheduled = days.find((day) => weekday(day) === n && !completed(day.id, date));
  if (cfg.mode !== 'adaptive') return scheduled || (!days.some((x) => weekday(x) >= 0) ? cycle : undefined);
  const missed = days.filter(
    (day) =>
      weekday(day) >= 0 && weekday(day) !== n && !completed(day.id, shift(date, -((n - weekday(day) + 7) % 7))),
  );
  return missed.find((day) => day.id === cycle?.id) || scheduled || missed[0] || cycle;
}
export function phase(t: Training, date: string) {
  const weeks = t.cycle?.split('\n').filter((x) => x.trim()) || [];
  const i = Math.floor((Date.parse(date) - Date.parse(t.start || '')) / 604800000);
  return i >= 0 && weeks.length ? weeks[i % weeks.length] : '';
}
export function estimate(e: Move) {
  return (e.sets + (e.warmups || 0)) * ((timed(e) ? e.seconds || 30 : 40) + (e.rest ?? 90)) + 45;
}
export function shorten(list: Move[], limit: number) {
  if (!limit) return list;
  let budget = limit * 60;
  const selected = new Set<Move>();
  for (const e of [...list].sort(
    (a, b) => Number(!!b.required) - Number(!!a.required) || (b.priority || 0) - (a.priority || 0),
  )) {
    if (selected.has(e)) continue;
    const group = e.superset ? list.filter((x) => x.superset === e.superset) : [e];
    const time = group.reduce((n, x) => n + estimate(x), 0);
    if (group.some((x) => x.required) || time <= budget || !selected.size) {
      group.forEach((x) => selected.add(x));
      budget -= time;
    }
  }
  return list.filter((x) => selected.has(x));
}
export function prepare(list: Move[], week = '') {
  const percent = Number(week.match(/(\d+)%/)?.[1] || 100);
  return list.map((e) => {
    const warm = timed(e) ? 0 : Math.min(10, e.warmups || 0);
    const count = Math.max(
      1,
      Math.min(30 - warm, Math.round(((e.sets || 1) * Math.max(10, Math.min(150, percent))) / 100)),
    );
    return {
      ...e,
      sets: count + warm,
      movementId: e.movementId || identity(e.name),
      rows: Array.from({ length: count + warm }, (_, i) => ({
        w: '',
        r: '',
        done: false,
        ...(i < warm ? { kind: 'warmup' } : {}),
      })),
    };
  });
}
export function replaceMove(list: Session['ex'], index: number, name: string, sets?: number, reps?: string) {
  const prev = list[index],
    done = prev.rows.filter((r) => r.done);
  const replacement = {
    ...defaults(name),
    id: crypto.randomUUID(),
    movementId: identity(name),
    rest: prev.rest,
    superset: prev.superset,
    sets: Math.max(1, (sets ?? prev.rows.length) - done.length),
    reps: reps || prev.reps,
  };
  const items = prepare([replacement]);
  if (done.length)
    list.splice(index, 1, { ...prev, rows: done, sets: done.length, superset: undefined }, ...items);
  else list.splice(index, 1, ...items);
}
export function alternatives(e: Move, list: string[], t: Training, history: Session[]) {
  const g = gym(t),
    omit = g.excluded
      .toLowerCase()
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
  const group = classify(e.name),
    secondary = muscleInfo(e.name).secondary;
  const pattern = (n: string) =>
    n.toLowerCase().match(/жим|тяга|сгибан|разгибан|присед|press|row|curl|squat/)?.[0];
  const used = new Set(history.flatMap((x) => x.ex.map((y) => y.name)));
  return [...new Set([e.alternate, ...list])]
    .filter(
      (n): n is string =>
        !!n &&
        identity(n) !== identity(e.name) &&
        !omit.some((x) => n.toLowerCase().includes(x)) &&
        (!g.equipment.length || g.equipment.includes(lookup(n)?.equipment || 'other')) &&
        (n === e.alternate || classify(n) === group),
    )
    .map((n) => ({
      n,
      score:
        Number(n === e.alternate) * 20 +
        Number(used.has(n)) * 2 +
        Number(!!pattern(n) && pattern(n) === pattern(e.name)) * 4 +
        Number(/наклон|incline/i.test(n) === /наклон|incline/i.test(e.name)) +
        muscleInfo(n).secondary.filter((x) => secondary.includes(x)).length,
    }))
    .sort((a, b) => b.score - a.score)
    .slice(0, 4);
}
export const completed = (d: Diary) =>
  Object.values(d.sessions)
    .filter((s) => s.finished && s.date <= today())
    .sort((a, b) => b.date.localeCompare(a.date) || (b.endedAt || 0) - (a.endedAt || 0));
