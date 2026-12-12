import { initialize } from './bootstrap';
import React, { lazy, Suspense, useEffect, useLayoutEffect, useState, useSyncExternalStore } from 'react';
import { createRoot } from 'react-dom/client';
import Home from './Home';
import Recovery from './Recovery';
import Calendar from './Calendar';
import Progress from './Progress';
import Workout from './Workout';
import LocalScreens from './LocalScreens';
import Backup from './Backup';
import DiaryNotice, { reportDiaryError, subscribeDiary } from './DiaryNotice';
import Measures from './Measures';
import Plans from './Plans';
import Coach from './Coach';
import Settings, { applyAppearance } from './Settings';
import Library from './Library';
import { readDiaryRaw } from './diary-store.js';
import { migrateInlinePhotos } from './storage';
import { openCurrentWorkout, selectWorkout } from './workout-context';
import AccountPanel, { SyncIndicator } from './cloud/AccountPanel';
import { useAccount, type AccountAccess } from './cloud/useAccount';
import './legacy.css';
import './react-motion.css';

const Body = lazy(() => import('./Body'));
const primary = ['home', 'workout', 'progress', 'plans', 'more'];
const names = [
  ['home', 'Главная', '⌂'], ['workout', 'Зал', '▥'], ['progress', 'Прогресс', '↗'],
  ['plans', 'Планы', '▤'], ['more', 'Ещё', '•••'],
];
const more = [
  ['calendar', 'Календарь', 'История по дням'], ['nutrition', 'Питание', 'Калории и БЖУ'],
  ['body', 'Фото', 'Динамика внешнего вида'], ['measures', 'Замеры', 'Вес и объёмы'],
  ['recovery', 'Анатомия нагрузки', '3D-карта мышц и восстановление'],
  ['library', 'Упражнения', 'Техника выполнения'], ['profile', 'Профиль', 'Личные настройки'],
  ['coach', 'Помощник', 'Регулярность и рабочие веса'], ['settings', 'Настройки', 'Тема и таймер отдыха'],
  ['backup', 'Резервная копия', 'Все данные и фотографии'],
  ['legacy', 'Дневник', 'Классический интерфейс'],
];
class ScreenBoundary extends React.Component<{children: React.ReactNode}, {failed: boolean}> {
  state = {failed: false};
  static getDerivedStateFromError() { return {failed: true}; }
  render() {
    return this.state.failed
      ? <section className="card"><h2>Не удалось открыть раздел</h2><p>Данные не удалены. Попробуй обновить приложение.</p><button onClick={() => location.reload()}>Обновить</button></section>
      : this.props.children;
  }
}

function App({account}: {account: AccountAccess}) {
  useSyncExternalStore(subscribeDiary, readDiaryRaw);
  const [screen, setScreen] = useState(() => {
    const previous = localStorage.getItem('gym-react-screen');
    if (account.diary && previous === 'body') return 'profile';
    return previous && previous !== 'legacy' ? previous : 'home';
  });
  useEffect(() => { localStorage.setItem('gym-react-screen', screen); }, [screen]);
  useLayoutEffect(() => {
    const key = 'gym-scroll-' + screen;
    const restore = () => window.scrollTo(0, Number(sessionStorage.getItem(key) || 0));
    restore();
    const frame = requestAnimationFrame(restore);
    const save = () => sessionStorage.setItem(key, String(window.scrollY));
    const hide = () => { if (document.visibilityState === 'hidden') save(); };
    window.addEventListener('scroll', save, {passive: true});
    window.addEventListener('pagehide', save);
    document.addEventListener('visibilitychange', hide);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('scroll', save);
      window.removeEventListener('pagehide', save);
      document.removeEventListener('visibilitychange', hide);
    };
  }, [screen]);
  function navigate(target: string) {
    if (target === 'legacy') {
      location.assign(new URL('../', location.href));
      return;
    }
    setScreen(target);
  }
  function tab(target: string) {
    if (target === 'workout' && screen !== 'workout') openCurrentWorkout();
    navigate(target);
  }
  const fallback = <p role="status">Загрузка раздела…</p>;
  return <>
    <header className="react-brand">
      <b>GYM<span>TRACKER</span></b>
      <SyncIndicator diary={account.diary} onOpen={() => navigate('profile')}/>
      <button onClick={() => navigate('profile')} aria-label="Профиль">○</button>
    </header>
    <div className="react-switch" aria-label="Навигация">
      {names.map(([key,label,icon]) => <button key={key} className={screen === key || (key === 'more' && !primary.includes(screen)) ? 'primary' : ''} onClick={() => tab(key)}>
        <span aria-hidden="true">{icon}</span>{label}
      </button>)}
    </div>
    <DiaryNotice/>
    <ScreenBoundary key={screen}>
      <Suspense fallback={fallback}>
        <div className="react-screen">
          {screen === 'progress' && <><button className="wide" onClick={() => navigate('calendar')}>Календарь тренировок</button><Progress/></>}
          {screen === 'calendar' && <Calendar open={(date,plan,day) => {selectWorkout(date,day,plan); navigate('workout');}}/>}
          {screen === 'home' && <Home navigate={navigate}/>}
          {screen === 'workout' && <Workout/>}
          {screen === 'library' && <Library/>}
          {screen === 'body' && !account.diary && <Body/>}
          {screen === 'measures' && <Measures/>}
          {(screen === 'recovery' || screen === 'anatomy') && <Recovery/>}
          {screen === 'more' && <><h1>Ещё</h1><div className="more-grid">{more.filter(([key]) =>
            !account.diary || (key !== 'body' && key !== 'legacy')
          ).map(([key,label,description]) =>
            <button className="card more-tile" key={key} onClick={() => navigate(key)}><b>{label}</b><small>{description}</small><span>›</span></button>
          )}</div></>}
          {screen === 'plans' && <Plans/>}
          {screen === 'coach' && <Coach/>}
          {screen === 'settings' && <Settings/>}
          {screen === 'backup' && <Backup account={account.diary}/>}
          {screen === 'profile' && <AccountPanel account={account}/>}
          {(screen === 'nutrition' || screen === 'profile') && <LocalScreens key={screen} screen={screen}/>}
        </div>
      </Suspense>
    </ScreenBoundary>
  </>;
}

function Product({guestError}: {guestError: boolean}) {
  const account = useAccount();
  if (account.initializing || (account.signedIn && !account.diary && !account.connectionFailed)) {
    return <p role="status">Открываем дневник…</p>;
  }
  if (account.signedIn && !account.diary) return <AccountPanel account={account}/>;
  if (guestError && !account.diary) {
    return <section>
      <h1>Не удалось загрузить данные</h1>
      <p>Существующие записи защищены от перезаписи.</p>
      <AccountPanel account={account}/>
      <Backup damaged/>
    </section>;
  }
  return <App key={account.id ?? 'guest'} account={account}/>;
}

async function start() {
  const root = createRoot(document.getElementById('root')!);
  let guestError = false;
  try {
    await initialize();
    applyAppearance(JSON.parse(readDiaryRaw() || '{}'));
    void migrateInlinePhotos().catch(() => reportDiaryError('Фото пока остаются в дневнике. Скачай копию.'));
  } catch {
    guestError = true;
  }
  root.render(<Product guestError={guestError}/>);
}

void start();
if ('serviceWorker' in navigator) void navigator.serviceWorker.register('./sw.js').catch(() => {});
