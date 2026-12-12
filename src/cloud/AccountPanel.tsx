import { useState, useSyncExternalStore } from 'react';
import { downloadDiary, exportLocalDiary } from '../Backup';
import { defaultPlan } from '../bootstrap';
import { ask } from '../diary-dialog.js';
import { legacyDiary } from '../diary-format.js';
import { guestDiaryStore } from '../diary-store.js';
import { parseDiary } from './model';
import type { SyncState } from './sync';
import type { AccountAccess } from './useAccount';

const inactive: SyncState = {status:'pending',pending:0};
const subscribeInactive = () => () => {};
const inactiveState = () => inactive;
const statusText = {
  synced: 'Сохранено в облаке',
  saving: 'Сохраняется на устройстве…',
  syncing: 'Синхронизация…',
  pending: 'Ждёт синхронизации',
  offline: 'Без интернета',
  conflict: 'Есть конфликт с записью на другом устройстве',
  error: 'Связь с базой прервана',
};

export function SyncIndicator({diary, onOpen}: {diary: AccountAccess['diary']; onOpen: () => void}) {
  const state = useSyncExternalStore(diary?.subscribe ?? subscribeInactive,diary?.getStatus ?? inactiveState);
  return diary && <button className="cloud-indicator" onClick={onOpen}>
    <span aria-live="polite">{statusText[state.status]}</span>
  </button>;
}

export default function AccountPanel({account, signInPage = false}: {account: AccountAccess; signInPage?: boolean}) {
  const diary = account.diary;
  const state = useSyncExternalStore(diary?.subscribe ?? subscribeInactive,diary?.getStatus ?? inactiveState);
  const [busy,setBusy] = useState(false);
  const [message,setMessage] = useState('');
  let local: string | null = null;
  let localCount: number | null = null;
  if (diary) {
    try {
      const saved = guestDiaryStore().read();
      local = saved ?? localStorage.getItem('gym-v2');
      if (saved === null && local !== null) local = JSON.stringify(legacyDiary(JSON.parse(local),defaultPlan));
      if (local) localCount = Object.keys(parseDiary(local).sessions).length;
    } catch { /* The raw local diary can still be downloaded. */ }
  }
  async function importLocal() {
    if (!diary || !local || !await ask(
      'Добавить тренировки и программы локального дневника в этот Google-аккаунт? Существующие записи сохранятся. Фото останутся в локальном дневнике.',
      'Перенести',
    )) return;
    setBusy(true);
    try {
      const saved = await diary.importLocal(local);
      setMessage(saved ? 'Перенос готов. Новые записи появятся в облаке после синхронизации.' : 'Перенос прерван. Локальная копия сохранена.');
    } catch {
      setMessage('Перенос прерван. Локальная копия сохранена.');
    } finally {
      setBusy(false);
    }
  }

  async function useCloudVersion() {
    if (!diary || !await ask('Загрузить версии тренировок из базы? Текущий вариант сохранится отдельной копией на устройстве.','Загрузить')) return;
    setBusy(true);
    try {
      await diary.useCloudVersion();
      setMessage('Облачный дневник восстановлен. Локальную копию можно скачать.');
    } catch {
      setMessage('Синхронизация прервана. Текущая запись сохранена.');
    } finally {
      setBusy(false);
    }
  }

  async function signOut() {
    if (state.pending && !await ask('На этом устройстве остались изменения для синхронизации. Они будут доступны после повторного входа в этот аккаунт.','Выйти')) return;
    await account.signOut();
  }

  if (!account.configured) return null;
  return <section className="card" aria-label="Облачный дневник">
    {!signInPage && <h2>Облачный дневник</h2>}
    {account.error && <p role="alert">{account.error}</p>}
    {!account.signedIn
      ? <><p>Войди через Google, чтобы открыть дневник тренировок.</p>
        <button className="primary wide" onClick={() => void account.signIn()}>Войти через Google</button></>
      : <>
        <p>{account.email ?? 'Google-аккаунт'}</p>
        {diary && <>
          <p role="status">{statusText[state.status]}{state.pending ? ' · изменений: ' + state.pending : ''}</p>
          {state.status === 'offline' && <p className="muted">Доступны недавние тренировки и правки на этом устройстве.</p>}
          {state.status === 'conflict' ? <>
            <button className="wide" onClick={() => downloadDiary(diary.read()!,'gym-local-conflict.json')}>Скачать локальный вариант</button>
            <button className="wide" disabled={busy} onClick={() => void useCloudVersion()}>Загрузить облачный вариант</button>
          </> : <button className="wide" disabled={state.status === 'syncing'} onClick={() => void diary.synchronize()}>Синхронизировать сейчас</button>}
          {local && localCount !== null && <button className="wide" disabled={busy} onClick={() => void importLocal()}>
            Перенести локальный дневник{localCount > 0 ? ' · ' + localCount : ''}
          </button>}
          {local !== null && <button className="wide" onClick={() => void exportLocalDiary(local)}>Скачать локальный дневник</button>}
          {state.recovery && <button className="wide" onClick={() => downloadDiary(state.recovery!,'gym-before-cloud-restore.json')}>Скачать сохранённый локальный вариант</button>}
        </>}
        {account.connectionFailed && <button className="primary wide" onClick={account.retry}>Повторить подключение</button>}
        <button className="wide" onClick={() => void signOut()}>Выйти из аккаунта</button>
      </>}
    {message && <p role="status">{message}</p>}
  </section>;
}
