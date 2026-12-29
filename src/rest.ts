import { useEffect, useState } from 'react';

export const remaining = (deadline: number, now = Date.now()) => Math.max(0, Math.ceil((deadline - now) / 1000));
export const timerKey = (owner: string, key: string) => 'gym:rest:v2:' + owner + ':' + key;
export function readDeadline(id: string) {
  try {
    const end = Number(localStorage.getItem(id));
    return Number.isFinite(end) && end > Date.now() ? end : 0;
  } catch {
    return 0;
  }
}

// Persist on the input event itself. A suspended browser may never run a later effect.
export function useRest(owner: string, key: string) {
  const id = timerKey(owner, key);
  const [clock, setClock] = useState(() => ({ id, end: readDeadline(id), now: Date.now() }));
  const end = clock.id === id ? clock.end : readDeadline(id);
  function setEnd(value: number | ((old: number) => number)) {
    const now = Date.now();
    const next = typeof value === 'function' ? value(end) : value;
    const deadline = next > now ? next : 0;
    try {
      if (deadline) localStorage.setItem(id, String(deadline));
      else localStorage.removeItem(id);
    } catch {
      /* Keep the live clock when storage is unavailable. */
    }
    setClock({ id, end: deadline, now });
  }
  useEffect(() => {
    const tick = () => {
      const now = Date.now();
      if (end && now >= end) {
        try {
          if (localStorage.getItem(id) === String(end)) localStorage.removeItem(id);
        } catch {}
      }
      setClock((old) =>
        old.id === id && old.end === end && remaining(end, old.now) === remaining(end, now) && end > now
          ? old
          : { id, end: end > now ? end : 0, now },
      );
    };
    const sync = () => setClock({ id, end: readDeadline(id), now: Date.now() });
    tick();
    const t = end ? window.setInterval(tick, 250) : undefined;
    const events = ['pageshow', 'focus', 'storage'];
    events.forEach((name) => window.addEventListener(name, sync));
    document.addEventListener('visibilitychange', tick);
    document.addEventListener('resume', tick);
    return () => {
      clearInterval(t);
      events.forEach((name) => window.removeEventListener(name, sync));
      document.removeEventListener('visibilitychange', tick);
      document.removeEventListener('resume', tick);
    };
  }, [id, end]);
  return { left: remaining(end, clock.id === id ? clock.now : Date.now()), setEnd };
}
