import { useEffect, useState } from 'react';
import { downloadDiary } from './Backup';
import { CHANGE_EVENT, ERROR_EVENT, KEY, LEGACY_KEY, diaryStore, readDiaryRaw } from './diary-store.js';
import { Button } from './design/components';

export function subscribeDiary(refresh: () => void) {
  const changed = (event: StorageEvent) => {
    if (event.key === KEY || event.key === LEGACY_KEY || event.key === null) refresh();
  };
  window.addEventListener('storage', changed);
  window.addEventListener(CHANGE_EVENT, refresh);
  window.addEventListener('pageshow', refresh);
  document.addEventListener('visibilitychange', refresh);
  return () => {
    window.removeEventListener('storage', changed);
    window.removeEventListener(CHANGE_EVENT, refresh);
    window.removeEventListener('pageshow', refresh);
    document.removeEventListener('visibilitychange', refresh);
  };
}

export function reportDiaryError(message: string) {
  window.dispatchEvent(new CustomEvent(ERROR_EVENT, {detail: {message}}));
}

export default function DiaryNotice() {
  const [error, setError] = useState<{raw?: string; message: string} | null>(null);
  const [older, setOlder] = useState<string | null>(null);
  useEffect(() => {
    const failed = (event: Event) => setError((event as CustomEvent<{raw?: string; message: string}>).detail);
    const refresh = () => setOlder(diaryStore().legacyChanges());
    const unsubscribe = subscribeDiary(refresh);
    refresh();
    window.addEventListener(ERROR_EVENT, failed);
    return () => {
      unsubscribe();
      window.removeEventListener(ERROR_EVENT, failed);
    };
  }, []);
  if (!error && older === null) return null;
  const message = error?.raw
    ? 'Дневник не сохранён. Скачай копию изменений.'
    : error?.message ?? 'Найдены отдельные записи из ранее открытой версии дневника.';
  return <aside className="gym-diary-notice gym-card" role="status">
    <p>{message}</p>
    <Button icon="archive" onClick={() => {
      const raw = error?.raw ?? older ?? readDiaryRaw();
      if (raw !== null) downloadDiary(raw, error ? 'gym-unsaved.json' : 'gym-older-version.json');
    }}>{error ? 'Скачать копию' : 'Скачать записи старой версии'}</Button>
    {error && <Button tone="quiet" icon="close" aria-label="Закрыть сообщение" onClick={() => setError(null)}/>}
  </aside>;
}
