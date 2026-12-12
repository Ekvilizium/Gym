import { useEffect, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import { selectDiaryStore } from '../diary-store.js';
import { accountApi, cloudAuth, enterWithGoogle, finishSignIn } from './client';
import { browserJournal, browserWriteAhead } from './journal';
import { openAccountDiary, type AccountDiary } from './sync';

type Connected = {id: string; diary: AccountDiary};

function hasGoogleIdentity(session: Session) {
  const {provider,providers} = session.user.app_metadata;
  return provider === 'google' || (Array.isArray(providers) && providers.includes('google'));
}

function scopeWorkout(owner: string) {
  if (sessionStorage.getItem('gym-workout-owner') === owner) return;
  sessionStorage.removeItem('gym-workout-context');
  sessionStorage.removeItem('gym-rest-end');
  sessionStorage.setItem('gym-workout-owner',owner);
}

export function useAccount() {
  const [session,setSession] = useState<Session | null>(null);
  const [initializing,setInitializing] = useState(Boolean(cloudAuth));
  const [connected,setConnected] = useState<Connected | null>(null);
  const [error,setError] = useState('');
  const [connectionFailed,setConnectionFailed] = useState(false);
  const [attempt,setAttempt] = useState(0);
  const id = session?.user.id;

  useEffect(() => {
    const client = cloudAuth;
    if (!client) return;
    let active = true;
    let starting = true;
    function updateSession(updated: Session | null) {
      if (updated && !hasGoogleIdentity(updated)) {
        setSession(null);
        setError('Для Gym нужен вход через Google.');
        return;
      }
      setSession(updated);
    }
    const {data} = client.auth.onAuthStateChange((_event, updated) => {
      if (active && !starting) updateSession(updated);
    });
    void finishSignIn(client).then(updated => {
      if (active) updateSession(updated);
    }).catch(cause => {
      if (active) setError(cause instanceof Error ? cause.message : 'Вход не завершён.');
    }).finally(() => {
      starting = false;
      if (active) setInitializing(false);
    });
    return () => {
      active = false;
      data.subscription.unsubscribe();
    };
  }, []);

  useEffect(() => {
    const client = cloudAuth;
    setConnectionFailed(false);
    setConnected(null);
    if (initializing) return;
    if (!id || !client) {
      if (client && sessionStorage.getItem('gym-workout-owner')) scopeWorkout('guest');
      return;
    }
    let cancelled = false;
    let diary: AccountDiary | undefined;
    const update = () => { if (diary && document.visibilityState !== 'hidden') void diary.synchronize(); };
    void openAccountDiary({account:id,api:accountApi(client,id),storage:browserJournal,writeAhead:browserWriteAhead})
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

  async function signIn() {
    if (!cloudAuth) return;
    setError('');
    try {
      await enterWithGoogle(cloudAuth);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Не удалось войти.');
    }
  }

  async function signOut() {
    if (!cloudAuth) return;
    setError('');
    const {error} = await cloudAuth.auth.signOut({scope:'local'});
    if (error) setError('Не удалось завершить сеанс. Повтори, когда появится интернет.');
  }

  return {
    configured: Boolean(cloudAuth), id, email: session?.user.email, signedIn: Boolean(id), error,
    diary: connected?.id === id ? connected?.diary : undefined,
    initializing, connectionFailed,
    retry: () => setAttempt(number => number + 1), signIn, signOut,
  };
}

export type AccountAccess = ReturnType<typeof useAccount>;
