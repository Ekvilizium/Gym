import { useState } from 'react';
import { useRest } from './rest';
import { choose, diary, settings, update } from './training';
import { selectWorkout, today } from './workout-context';
import { Button } from './design/components';
import { ask } from './diary-dialog.js';
export function goTrain(navigate: (screen: string) => void) {
  const data = diary(),
    date = today();
  const draft = Object.entries(data.sessions)
    .filter(([, s]) => s.date <= date && !s.finished && s.ex.some((e) => e.rows.some((r) => r.done)))
    .sort((a, b) => (b[1].startedAt || 0) - (a[1].startedAt || 0))[0];
  const p = data.plans.find((x) => x.id === data.active) || data.plans[0];
  if (draft) {
    const [date, plan, day] = draft[0].split('|');
    selectWorkout(date, day, plan);
  } else if (p?.days.length) {
    const day =
      choose(p, date, data) || p.days.find((day) => !data.sessions[[date, p.id, day.id].join('|')]) || p.days[0];
    selectWorkout(date, day.id, p.id, false);
  } else {
    navigate('plans');
    return;
  }
  localStorage.setItem('gym-focus-open', '1');
  navigate('workout');
}
export function Resume({ owner, go }: { owner: string; go: () => void }) {
  const draft = Object.entries(diary().sessions)
    .filter(([, s]) => !s.finished && s.date <= today() && s.ex.some((e) => e.rows.some((r) => r.done)))
    .sort((a, b) => (b[1].startedAt || 0) - (a[1].startedAt || 0))[0];
  const { left } = useRest(owner, draft?.[0] || '');
  if (!draft) return null;
  const [date, plan, day] = draft[0].split('|');
  return (
    <button
      className="resume"
      onClick={() => {
        selectWorkout(date, day, plan);
        localStorage.setItem('gym-focus-open', '1');
        go();
      }}
    >
      {left ? 'Отдых ' + Math.floor(left / 60) + ':' + String(left % 60).padStart(2, '0') : 'Продолжить'} ·{' '}
      {draft[1].name}
    </button>
  );
}
export function Versions() {
  const t = settings();
  if (!t.versions?.length) return null;
  return (
    <details className="suite">
      <summary>История программ</summary>
      {t.versions.map((v, i) => (
        <Button
          key={i}
          onClick={async () => {
            if (await ask('Восстановить как отдельную программу?', 'Создать копию'))
              await update((_, d) => {
                d.plans.push({ ...v, id: crypto.randomUUID(), name: v.name + ' · версия ' + (v.revision || 1) });
              });
          }}
        >
          {v.name} · версия {v.revision || 1}
        </Button>
      ))}
    </details>
  );
}
