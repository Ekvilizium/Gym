import { request } from './client';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { downloadDiary, exportLocalDiary } from '../Backup';
import { defaultPlan } from '../bootstrap';
import { ask } from '../diary-dialog.js';
import { legacyDiary } from '../diary-format.js';
import { guestDiaryStore } from '../diary-store.js';
import { parseDiary } from './model';
import type { SyncState } from './sync';
import type { AccountAccess } from './useAccount';
import { Button } from '../design/components';

const inactive: SyncState = {status:'pending',pending:0};
const subscribeInactive = () => () => {};
const inactiveState = () => inactive;
const statusText = {
  synced: 'Сохранено на сервере',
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
      'Добавить тренировки и программы локального дневника в этот аккаунт Gym? Существующие записи сохранятся. Фото останутся в локальном дневнике.',
      'Перенести',
    )) return;
    setBusy(true);
    try {
      const saved = await diary.importLocal(local);
      setMessage(saved ? 'Перенос готов. Новые записи появятся на сервере после синхронизации.' : 'Перенос прерван. Локальная копия сохранена.');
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
  return <section className="gym-card gym-account-panel" aria-label="Облачный дневник">
    {!signInPage && <h2>Облачный дневник</h2>}
    {account.error && <p role="alert">{account.error}</p>}
    {!account.signedIn
      ? <GoogleSignIn account={account}/>
      : <>
        <p>{account.email ?? 'аккаунт Gym'}</p>
        {diary && <>
          <p role="status">{statusText[state.status]}{state.pending ? ' · изменений: ' + state.pending : ''}</p>
          {state.status === 'offline' && <p className="muted">Доступны недавние тренировки и правки на этом устройстве.</p>}
          {state.status === 'conflict' ? <>
            <Button onClick={() => downloadDiary(diary.read()!,'gym-local-conflict.json')}>Скачать локальный вариант</Button>
            <Button disabled={busy} onClick={() => void useCloudVersion()}>Загрузить облачный вариант</Button>
          </> : <Button disabled={state.status === 'syncing'} onClick={() => void diary.synchronize()}>Синхронизировать сейчас</Button>}
          {local && localCount !== null && <Button disabled={busy} onClick={() => void importLocal()}>
            Перенести локальный дневник{localCount > 0 ? ' · ' + localCount : ''}
          </Button>}
          {local !== null && <Button onClick={() => void exportLocalDiary(local)}>Скачать локальный дневник</Button>}
          {state.recovery && <Button onClick={() => downloadDiary(state.recovery!,'gym-before-cloud-restore.json')}>Скачать сохранённый локальный вариант</Button>}
        </>}
        {account.connectionFailed && <Button tone="primary" onClick={account.retry}>Повторить подключение</Button>}
        <Button className="gym-destructive" tone="quiet" onClick={() => void signOut()}>Выйти из аккаунта</Button>
      </>}
    {message && <p role="status">{message}</p>}
  </section>;
}

type GoogleId = {
  initialize(options:{client_id:string,nonce:string,callback:(response:{credential:string})=>void}):void;
  renderButton(parent:HTMLElement,options:object):void;
};
function GoogleSignIn({account}:{account:AccountAccess}){
  const target=useRef<HTMLDivElement>(null);
  const [status,setStatus]=useState('Подключаем Google…');
  const signIn=useRef(account.signIn);
  signIn.current=account.signIn;
  useEffect(()=>{
    let active=true;
    const script=document.createElement('script');
    const googleId=()=> (window as Window & {google?:{accounts:{id:GoogleId}}}).google?.accounts.id;
    async function load(){
      const {clientId,nonce}=await request('config');
      if(!active)return;
      if(!clientId){setStatus('Вход через Google пока не настроен.');return}
      if(!googleId())await new Promise<void>((resolve,reject)=>{
        script.src='https://accounts.google.com/gsi/client';
        script.onload=()=>resolve();
        script.onerror=reject;
        document.head.append(script);
      });
      if(!active||!target.current)return;
      const id=googleId();
      if(!id)throw new Error();
      id.initialize({client_id:clientId,nonce,callback:({credential})=>{
        if(active)void signIn.current(credential);
      }});
      id.renderButton(target.current,{type:'standard',theme:'filled_black',size:'large',shape:'pill',locale:'ru'});
      setStatus('');
    }
    void load().catch(()=>{if(active)setStatus('Не удалось загрузить Google. Проверь соединение и обнови страницу.')});
    return ()=>{active=false;script.remove()};
  },[]);
  return <><p>Войди через Google, чтобы открыть дневник тренировок.</p>
    <div ref={target}/>{status&&<p role="status">{status}</p>}</>;
}
