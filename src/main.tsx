import React, { Suspense, useEffect, useLayoutEffect, useState, useSyncExternalStore } from 'react';
import { createRoot } from 'react-dom/client';
import Home from './Home';
import Recovery from './Recovery';
import Calendar from './Calendar';
import Progress from './Progress';
import Workout from './Workout';
import LocalScreens from './LocalScreens';
import Backup from './Backup';
import DiaryNotice, { subscribeDiary } from './DiaryNotice';
import Measures from './Measures';
import Plans from './Plans';
import Coach from './Coach';
import Settings, { applyAppearance } from './Settings';
import Library from './Library';
import PhotoPreview from './PhotoPreview';
import { readDiaryRaw } from './diary-store.js';
import { selectWorkout } from './workout-context';
import AccountPanel, { SyncIndicator } from './cloud/AccountPanel';
import { useAccount, type AccountAccess } from './cloud/useAccount';
import { Icon, IconSprite, type IconName } from './design/icons';
import { Button, changeView, Skeleton } from './design/components';
import { Destination, ScreenHeading } from './design/screens';
import './legacy.css';
import './react-motion.css';
import './design/app.css';
import {loadPersonalCatalog} from './exerciseDatabase'
import {Releases,releases} from "./Releases"
import {goTrain,Resume,Versions} from './Resume'
import {TrainingSettings} from './Planner'
import './suite.css'

const tabs = [
  {key:'home',label:'Сегодня',icon:'home'},
  {key:'plans',label:'Программы',icon:'program'},
  {key:'workout',label:'В зал',icon:'lift'},
  {key:'progress',label:'Прогресс',icon:'history'},
  {key:'profile',label:'Профиль',icon:'user'},
] satisfies {key:string;label:string;icon:IconName}[];
const parents: Record<string,string> = {
  workout:'home', calendar:'progress', recovery:'progress', anatomy:'progress', library:'plans',
  profile:'home', photos:'profile', measures:'profile', settings:'profile', backup:'profile', nutrition:'profile', coach:'profile',
};
const profileLinks = [
  ['measures','ruler','Замеры тела'], ['photos','camera','Фото прогресса'],
  ['nutrition','flame','Питание'], ['coach','lift','Помощник'],
  ['settings','settings','Настройки'], ['backup','archive','Резервная копия'],
] as const;

class ScreenBoundary extends React.Component<{children: React.ReactNode}, {failed: boolean}> {
  state = {failed: false};
  static getDerivedStateFromError() { return {failed: true}; }
  render() {
    return this.state.failed
      ? <section className="gym-card"><h2>Не удалось открыть раздел</h2><Button onClick={() => location.reload()}>Обновить</Button></section>
      : this.props.children;
  }
}

function App({account}: {account: AccountAccess}) {
  const sync=useSyncExternalStore(account.diary!.subscribe,account.diary!.getStatus);const snapshot = useSyncExternalStore(subscribeDiary, readDiaryRaw);
  loadPersonalCatalog(snapshot);
  const [screen, setScreen] = useState(() => {
    const previous = localStorage.getItem('gym-react-screen') ?? '';
    if (previous === 'body' || previous === 'more') return 'profile';
    return Object.hasOwn(parents,previous) || tabs.some(tab=>tab.key===previous) ? previous : 'home';
  });
  const [history,show]=useState(false);const [workoutParent,setWorkoutParent] = useState('home');
  useEffect(() => { localStorage.setItem('gym-react-screen', screen); }, [screen]);
  useEffect(() => { applyAppearance(JSON.parse(snapshot ?? '{}')); }, [snapshot]);
  useLayoutEffect(() => {
    const key = 'gym-scroll-' + screen;
    window.scrollTo(0, Number(sessionStorage.getItem(key) || 0));
    const save = () => sessionStorage.setItem(key, String(window.scrollY));
    const hide = () => { if (document.visibilityState === 'hidden') save(); };
    window.addEventListener('scroll', save, {passive: true});
    window.addEventListener('pagehide', save);
    document.addEventListener('visibilitychange', hide);
    return () => {
      window.removeEventListener('scroll', save);
      window.removeEventListener('pagehide', save);
      document.removeEventListener('visibilitychange', hide);
    };
  }, [screen]);

  function navigate(target: string) {
    if (target === screen) return;
    if (target === 'workout') setWorkoutParent(screen);
    if (target === 'workout' || screen === 'workout') setScreen(target);
    else changeView(() => setScreen(target));
  }

  const active = tabs.findIndex(tab => tab.key === screen || tab.key === parents[screen] && screen !== 'profile');
  const avatar = account.email?.trim().charAt(0).toLocaleUpperCase('ru-RU');
  return <div className={screen === 'workout' ? 'gym-app gym-app--workout' : 'gym-app'}>
    <header className="gym-app-header">
      <div className="gym-app-header-inner">
        {parents[screen]
          ? <Button tone="quiet" className="gym-app-back" icon="back" onClick={() => navigate(screen==='workout'?workoutParent:parents[screen])}>Назад</Button>
          : <button className="gym-wordmark" type="button" onClick={() => navigate('home')} aria-label="Gym, сегодня"><span aria-hidden="true"><Icon name="lift"/></span>Gym</button>}
        <div className="gym-app-account">
          <SyncIndicator diary={account.diary} onOpen={() => navigate('profile')}/>
          <Button className="gym-avatar" onClick={() => navigate('profile')} aria-label={screen==="workout"?"Профиль":"Мой аккаунт"}>{avatar || <Icon name="user"/>}</Button>
        </div>
      </div>
    </header>
    <DiaryNotice/>
    <main className="gym-screen">
      {sync.status!=='synced'&&['progress','coach','recovery'].includes(screen)&&<small>Показана доступная на устройстве история. Для полной статистики дождись синхронизации.</small>}<ScreenBoundary key={screen}>
        <Suspense fallback={<Skeleton label="Загрузка раздела"/>}>
          <div className="gym-screen-content gym-view-in" key={screen}>
            {screen === 'home' && <Home navigate={navigate}/>}
            {screen === 'progress' && <Progress navigate={navigate}/>}
            {screen === 'calendar' && <Calendar open={(date,plan,day) => {selectWorkout(date,day,plan);localStorage.setItem('gym-focus-open','0');navigate('workout');}}/>}
            {screen === 'workout' && <Workout owner={account.id!}/>}
            {screen === 'library' && <Library/>}
            {screen === 'measures' && <Measures/>}
            {screen === 'photos' && <PhotoPreview/>}
            {(screen === 'recovery' || screen === 'anatomy') && <Recovery/>}
            {screen === 'plans' && <Plans openLibrary={() => navigate('library')}/>}
            {screen === 'coach' && <Coach/>}
            {screen === 'nutrition' && <LocalScreens screen="nutrition"/>}
            {screen === 'settings' && <><Settings/><TrainingSettings/><Versions/></>}
            {screen === 'backup' && <Backup account={account.diary}/>}
            {screen === 'profile' && <>
              <ScreenHeading title="Профиль"/>
              <div className="gym-destinations">{profileLinks.map(([key,icon,title]) =>
                <Destination key={key} icon={icon} title={title} onClick={() => navigate(key)}/>)}</div>
              <Destination icon="history" title="История обновлений" detail={"Gym "+releases[0].version} onClick={()=>show(true)}/><LocalScreens screen="profile"/>
              <AccountPanel account={account}/>
            </>}
          </div>
        </Suspense>
      </ScreenBoundary>
    </main>
    {screen !== 'workout' && <nav className="gym-bottom-nav" aria-label="Навигация">
      <Resume owner={account.id!} go={()=>navigate("workout")}/><div className="gym-bottom-inner">
        {active >= 0 && <span className="gym-bottom-marker" style={{transform:'translateX(' + active*100 + '%)'}} aria-hidden="true"/>}
        {tabs.map(({key,label,icon},index) => <button key={key} type="button" aria-current={active === index ? 'page' : undefined} onClick={() => key==="workout"?goTrain(navigate):navigate(key)}>
          <Icon name={icon}/><span>{label}</span>
        </button>)}
      </div>
    </nav>}
    <Releases owner={account.id!} screen={screen} history={history} close={()=>show(false)}/>
  </div>;
}

function Product() {
  const account = useAccount();
  if (account.initializing || (account.signedIn && !account.diary && !account.connectionFailed)) {
    return <main className="gym-auth"><Skeleton label="Открываем дневник"/></main>;
  }
  if (!account.signedIn || !account.diary) {
    return <main className="gym-auth">
      <span className="gym-auth-symbol"><Icon name="lift"/></span>
      <h1>Вход в Gym</h1>
      {account.configured
        ? <AccountPanel account={account} signInPage/>
        : <p role="status">Вход в дневник временно недоступен.</p>}
    </main>;
  }
  return <App key={account.id} account={account}/>;
}

createRoot(document.getElementById('root')!).render(<><IconSprite/><Product/></>);
if ('serviceWorker' in navigator) void navigator.serviceWorker.register('./sw.js').catch(() => {});
