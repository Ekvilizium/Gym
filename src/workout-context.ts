import { isDiaryDate } from './diary-format.js';

const CONTEXT = 'gym-workout-context';
export const today = () => new Date().toLocaleDateString('sv-SE');

export type WorkoutContext = {date: string; day: string; plan?: string; explicit: boolean};

export function readWorkoutContext(): WorkoutContext {
  try {
    const owner=sessionStorage.getItem('gym-workout-owner');
    const restored=owner&&localStorage.getItem('gym-react-screen')==='workout'?localStorage.getItem(CONTEXT+':'+owner):null;
    const value = JSON.parse(sessionStorage.getItem(CONTEXT) ?? restored ?? 'null');
    if (isDiaryDate(value?.date) && typeof value.day === 'string') return value;
  } catch { /* A new entry uses today's date. */ }
  return {date: today(), day: '', explicit: false};
}

export function saveWorkoutContext(context: WorkoutContext) {
  sessionStorage.setItem(CONTEXT, JSON.stringify(context));
  const owner=sessionStorage.getItem('gym-workout-owner');
  if(owner)try{localStorage.setItem(CONTEXT+':'+owner,JSON.stringify(context))}catch{}
}

export function selectWorkout(date: string, day: string, plan?: string, explicit = true) {
  saveWorkoutContext({date, day, plan, explicit});
}

export function openCurrentWorkout() {
  const current = readWorkoutContext();
  if (current.date !== today()) sessionStorage.removeItem('gym-rest-end');
  selectWorkout(today(), '', undefined, false);
}
