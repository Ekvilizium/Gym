import { useEffect, useState } from 'react';
import { cloudAuth } from './cloud/client';
import { Button, Sheet } from './design/components';
import { diary } from './training';
import { readDeadline, timerKey } from './rest';

// Newest first. Increment build for each published group of release notes.
export const releases = [
  {
    build: 290000,
    version: '29.0.0',
    title: 'Тренировки в своём ритме',
    sections: [
      [
        'Новое',
        'В каталоге теперь 1 081 упражнение с русскими названиями. Добавляй свои в разделе «Программы» → «Библиотека упражнений».',
        'В разделе «Сегодня» выбери тренировку на 30, 45 или 60 минут. Расписание и зал настраиваются в профиле.',
      ],
      [
        'Улучшения',
        'Занят тренажёр? В меню упражнения подбери замену. Выполненные подходы сохранятся.',
        'В «Прогрессе» появились сравнение периодов, кардио и упражнения со своим весом.',
      ],
      [
        'Исправления',
        'После разблокировки таймер показывает, сколько отдыха осталось. Разминка больше не влияет на рекорды.',
      ],
    ],
  },
];
export const unread = (seen: number) => releases.filter((r) => r.build > seen);
export function Releases({
  owner,
  screen,
  history,
  close,
}: {
  owner: string;
  screen: string;
  history: boolean;
  close: () => void;
}) {
  const [seen, set] = useState<number | null>(null);
  const key = 'gym:release:' + owner;
  const build = releases[0].build;
  const [delay, wait] = useState(0);
  useEffect(() => {
    let live = true;
    async function sync() {
      if (!cloudAuth) return;
      let local = 0;
      try {
        local = Number(localStorage.getItem(key)) || 0;
      } catch {}
      if (local >= build) set(local);
      if (!navigator.onLine) return;
      try {
        const { data, error } = await cloudAuth.auth.getUser();
        if (!live || error || data.user?.id !== owner) return;
        const remote = Number(data.user.user_metadata?.gym_release) || 0;
        const latest = Math.max(remote, local);
        set(latest);
        try {
          localStorage.setItem(key, String(latest));
        } catch {}
        if (local > remote) await cloudAuth.auth.updateUser({ data: { gym_release: local } });
      } catch {
        /* Retry on the next connection. */
      }
    }
    void sync();
    window.addEventListener('online', sync);
    return () => {
      live = false;
      window.removeEventListener('online', sync);
    };
  }, [owner]);
  const pending = seen === null ? [] : unread(seen);
  const resting =
    seen !== null && seen < build && Object.keys(diary().sessions).some((id) => readDeadline(timerKey(owner, id)));
  useEffect(() => {
    if (!resting || !pending.length || screen === 'workout') return;
    const timer = setTimeout(() => wait((x) => x + 1), 2000);
    return () => clearTimeout(timer);
  }, [resting, screen, delay, pending.length]);
  if (!history && (!pending.length || screen === 'workout' || resting)) return null;
  function dismiss() {
    close();
    if (!pending.length) return;
    set(build);
    try {
      localStorage.setItem(key, String(build));
    } catch {}
    void cloudAuth?.auth.updateUser({ data: { gym_release: build } }).catch(() => {});
  }
  return (
    <Sheet title={history ? 'История обновлений' : 'Что нового в Gym'} onClose={dismiss}>
      {(history ? releases : pending).map((r) => (
        <article className="suite" key={r.build}>
          <strong className="release-version">GYM · {r.version}</strong>
          <h2>{r.title}</h2>
          {r.sections.map(([name, ...lines]) => (
            <section key={name}>
              <h3>{name}</h3>
              {lines.map((x) => (
                <p key={x}>{x}</p>
              ))}
            </section>
          ))}
        </article>
      ))}
      <Button tone="primary" className="gym-full-button" onClick={dismiss}>
        {history ? 'Готово' : 'Понятно'}
      </Button>
    </Sheet>
  );
}
