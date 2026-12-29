import { useEffect, useState } from 'react';

import { selectDiaryStore } from '../diary-store.js';
import { accountApi, request, type User } from './client';
import { browserJournal, browserWriteAhead } from './journal';
import { openAccountDiary, type AccountDiary } from './sync';

type Connected = {id: string; diary: AccountDiary};

function scopeWorkout(owner: string) {
  if (sessionStorage.getItem('gym-workout-owner') === owner) return;
  sessionStorage.removeItem('gym-workout-context');
  sessionStorage.removeItem('gym-rest-end');
  sessionStorage.setItem('gym-workout-owner',owner);
}

export function useAccount() {
  const [session,setSession] = useState<User | null>(null);
  const [initializing,setInitializing] = useState(true);
  const [connected,setConnected] = useState<Connected | null>(null);
  const [error,setError] = useState('');
  const [connectionFailed,setConnectionFailed] = useState(false);
  const [attempt,setAttempt] = useState(0);
  const id = session?.id;

  useEffect(()=>{
    let active=true;
    const expire=()=>{setSession(null);setError('Сеанс завершён. Войди снова.')};
    window.addEventListener('gym-expired',expire);
    void request('me').then(({user})=>{if(active)setSession(user)})
      .catch(()=>setError('Сервер недоступен. Проверь соединение.'))
      .finally(()=>setInitializing(false));
    return ()=>{active=false;window.removeEventListener('gym-expired',expire)};
  },[]);

  useEffect(() => {
    setConnectionFailed(false);
    setConnected(null);
    if (initializing) return;
    if (!id) {
      if (sessionStorage.getItem('gym-workout-owner')) scopeWorkout('guest');
      return;
    }
    let cancelled = false;
    let diary: AccountDiary | undefined;
    const update = () => { if (diary && document.visibilityState !== 'hidden') void diary.synchronize(); };
    void openAccountDiary({account:id,api:accountApi(id),storage:browserJournal,writeAhead:browserWriteAhead})
      .then(opened => {
        if (cancelled) {
          void opened.close(true).catch(() => {});
          return;
        }
        diary = opened;
        scopeWorkout(id);
        selectDiaryStore(opened);
        setError('');
        setConnected({id,diary:opened});
        void opened.synchronize();
      }).catch(() => {
        if (cancelled) return;
        setError('Не удалось открыть облачный дневник. Проверь интернет и повтори.');
        setConnectionFailed(true);
      });
    window.addEventListener('online',update);
    window.addEventListener('offline',update);
    document.addEventListener('visibilitychange',update);
    const timer = setInterval(update,30000);
    return () => {
      cancelled = true;
      clearInterval(timer);
      window.removeEventListener('online',update);
      window.removeEventListener('offline',update);
      document.removeEventListener('visibilitychange',update);
      if (diary) {
        selectDiaryStore(null,diary);
        void diary.close(true).catch(() => {});
      }
    };
  }, [id,attempt,initializing]);

  async function signIn(credential:string){
    setError('');
    try {setSession(await request('google',{credential}))}
    catch(e){setError(e instanceof Error?e.message:'Не удалось войти.')}
  }
  async function signOut(){
    try{await request('logout');setSession(null);setError('')}
    catch{setError('Не удалось выйти. Проверь соединение.')}
  }

  return {
    configured: true, id, email: session?.email, signedIn: Boolean(id), error,
    diary: connected?.id === id ? connected?.diary : undefined,
    initializing, connectionFailed,
    retry: () => setAttempt(number => number + 1), signIn, signOut,
  };
}

export type AccountAccess = ReturnType<typeof useAccount>;
