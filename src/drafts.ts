import {timerKey} from './rest';
import { ask } from './diary-dialog.js';
import { isDiaryDate } from './diary-format.js';
import { readDiaryRaw, writeDiary } from './diary-store.js';
import { readWorkoutContext } from './workout-context';

export async function removeDraft(key: string, expected = readDiaryRaw()) {
  const state = JSON.parse(expected ?? 'null');
  if (state?.version !== 3 || state.sessions?.[key]?.finished !== false) throw new Error('Invalid draft');
  delete state.sessions[key];
  if (!await writeDiary(state, expected).result) throw new Error('Draft was not removed');
}

export const confirmDraftRemoval = () => ask(
  'Отменить тренировку? Введённые веса, повторения и подходы будут удалены.',
  'Отменить тренировку',
);

export function clearDraftTimer(key: string) {
  const [date, , day] = key.split('|');
  try{localStorage.removeItem(timerKey(sessionStorage.getItem('gym-workout-owner')||'',key))}catch{}
  const context = readWorkoutContext();
  if (context.date === date && context.day === day) sessionStorage.removeItem('gym-rest-end');
}

export async function moveDraft(key: string, date: string, expected = readDiaryRaw()) {
  const state = JSON.parse(expected ?? 'null');
  const [old, plan, day] = key.split('|');
  const session = state?.sessions?.[key];
  if (state?.version !== 3 || session?.finished !== false || !plan || !day || !isDiaryDate(date)) {
    throw new Error('Invalid draft');
  }
  const target = date + '|' + plan + '|' + day;
  if (target === key) return target;
  if (state.sessions[target]) throw new Error('Destination occupied');
  state.sessions[target] = {...session, date, originalDate: session.originalDate || old};
  delete state.sessions[key];
  if (!await writeDiary(state, expected).result) throw new Error('Draft was not moved');
  return target;
}
