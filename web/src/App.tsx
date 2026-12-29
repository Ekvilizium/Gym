import {Component, lazy, Suspense, useEffect, useMemo, useState, useSyncExternalStore, type ReactNode} from 'react'
import {applyUpdate, useUpdateReady} from './data/update'
import {activeWorkout} from './data/actions'
import {askStart} from './data/intent'
import {AppContext, useApp, usePref, useSession, useSync, type App as AppValue} from './data/hooks'
import {useRest} from './data/rest'
import {recheck} from './data/session'
import {setsDone, setsTotal} from './domain/metrics'
import Auth, {GoogleButton} from './screens/Auth'
import {InstallHint, WhatsNew} from './screens/Welcome'
import {Icon, type IconName} from './ui/icons'
import {fmtClock, Sheet, Toasts} from './ui/kit'
import {go, useRoute} from './ui/router'

const Today = lazy(() => import('./screens/Today'))
const Live = lazy(() => import('./workout/Live'))
const WorkoutView = lazy(() => import('./workout/WorkoutView'))
const Plans = lazy(() => import('./screens/Plans'))
const PlanEditor = lazy(() => import('./screens/PlanEditor'))
const Library = lazy(() => import('./screens/Library'))
const Progress = lazy(() => import('./screens/Progress'))
const ExerciseStats = lazy(() => import('./screens/ExerciseStats'))
const History = lazy(() => import('./screens/History'))
const Muscles = lazy(() => import('./screens/Muscles'))
const BodyScreen = lazy(() => import('./screens/Body'))
const Photos = lazy(() => import('./screens/Photos'))
const Nutrition = lazy(() => import('./screens/Nutrition'))
const Insights = lazy(() => import('./screens/Insights'))
const Profile = lazy(() => import('./screens/Profile'))
const Settings = lazy(() => import('./screens/Settings'))
const Backup = lazy(() => import('./screens/Backup'))

const TABS: {path: string; label: string; icon: IconName; match: string[]}[] = [
  {path: '/', label: 'Сегодня', icon: 'today', match: ['', 'insights']},
  {path: '/plans', label: 'Программы', icon: 'plans', match: ['plans', 'library']},
  {path: '/progress', label: 'Прогресс', icon: 'chart', match: ['progress', 'history', 'exercise', 'muscles', 'workout']},
  {path: '/profile', label: 'Профиль', icon: 'user', match: ['profile', 'body', 'photos', 'nutrition', 'settings', 'backup']},
]

class Boundary extends Component<{children: ReactNode; name: string}, {failed: boolean}> {
  state = {failed: false}
  static getDerivedStateFromError() { return {failed: true} }
  componentDidUpdate(previous: {name: string}) { if (previous.name !== this.props.name && this.state.failed) this.setState({failed: false}) }
  render() {
    return this.state.failed
      ? <div className="page"><div className="empty"><Icon name="warn" size={40}/><h2 className="h3">Не удалось открыть раздел</h2>
          <p>Данные в безопасности: они сохранены на устройстве. Попробуй обновить страницу.</p>
          <button className="btn primary" onClick={() => location.reload()}>Обновить</button></div></div>
      : this.props.children
  }
}

const Loading = () => <div className="page" role="status" aria-busy="true" aria-label="Загрузка">
  <div className="skeleton" style={{height: 34, width: 180}}/>
  <div className="skeleton mt6" style={{height: 220}}/>
  <div className="skeleton mt4" style={{height: 90}}/>
</div>

/** Состояние сохранения — всегда на виду, одним словом. */
export function SyncBadge() {
  const status = useSync()
  const {verified} = useApp()
  const text = !verified ? 'Нужен вход' : {
    synced: 'Сохранено', pending: 'Сохраняется', syncing: 'Сохраняется', offline: 'Без сети',
    error: 'Нет связи', expired: 'Нужен вход', storage: 'Ошибка записи',
  }[status.state]
  return <button className="sync" data-state={verified ? status.state : 'expired'} onClick={() => go('/profile')}
    aria-label={`Состояние сохранения: ${text}` + (status.pending ? `, не отправлено: ${status.pending}` : '')}>
    <i/>{text}{status.pending > 0 && status.state !== 'syncing' && status.state !== 'pending' ? ` · ${status.pending}` : ''}
  </button>
}

function LiveBar() {
  const {store, user} = useApp()
  const version = useSyncExternalStore(store.subscribe, store.getVersion)
  const workout = useMemo(() => activeWorkout(store), [store, version])
  const training = usePref('training')
  const {rest, left, over} = useRest(user.id, training.signal !== false)
  if (!workout) return null
  const resting = rest && rest.workout === workout.id
  return <button className="livebar" onClick={() => go('/live')} aria-label="Вернуться к тренировке">
    <span className="grow">
      <b className="trunc" style={{display: 'block'}}>{workout.name}</b>
      <small>{resting ? (over ? 'Отдых закончился' : 'Отдых') : `Подходов: ${setsDone(workout)} из ${setsTotal(workout)}`}</small>
    </span>
    {resting && !over ? <span className="num">{fmtClock(left)}</span> : <Icon name="next"/>}
  </button>
}

function Shell({children, tab, hasLive}: {children: ReactNode; tab: number; hasLive: boolean}) {
  const {user} = useApp()
  const startLabel = hasLive ? 'Продолжить тренировку' : 'Начать тренировку'
  const start = () => { if (hasLive) go('/live'); else { askStart(); go('/') } }
  return <div className={'shell' + (hasLive ? ' has-livebar' : '')}>
    <aside className="rail">
      <div className="rail-brand"><Icon name="barbell" size={28}/>GYM</div>
      {TABS.map((item, i) => <button key={item.path} className="rail-item" aria-current={tab === i ? 'page' : undefined} onClick={() => go(item.path)}>
        <Icon name={item.icon} size={22}/>{item.label}</button>)}
      <button className={'btn rail-go ' + (hasLive ? 'good' : 'primary')} onClick={start}><Icon name={hasLive ? 'play' : 'plus'} size={20}/>{hasLive ? 'Продолжить' : 'Тренировка'}</button>
      <div className="rail-foot col gap2">
        <SyncBadge/>
        <div className="caption trunc" style={{padding: '0 8px'}}>{user.email}</div>
      </div>
    </aside>
    {children}
    {hasLive && <LiveBar/>}
    <nav className="nav" aria-label="Основная навигация">
      <div className="nav-inner">
        {TABS.slice(0, 2).map((item, i) => <button key={item.path} className="nav-item" aria-current={tab === i ? 'page' : undefined} onClick={() => go(item.path)}><Icon name={item.icon}/>{item.label}</button>)}
        <button className={'nav-go' + (hasLive ? ' live' : '')} onClick={start} aria-label={startLabel}><Icon name={hasLive ? 'play' : 'plus'} size={28} strokeWidth={2.4}/></button>
        {TABS.slice(2).map((item, i) => <button key={item.path} className="nav-item" aria-current={tab === i + 2 ? 'page' : undefined} onClick={() => go(item.path)}><Icon name={item.icon}/>{item.label}</button>)}
      </div>
    </nav>
  </div>
}

/** Сессия на сервере закончилась, но дневник открыт с устройства: просим войти, не блокируя работу. */
function Reauth() {
  const [open, setOpen] = useState(false)
  const [error, setError] = useState('')
  return <>
    <div className="banner" style={{margin: 'calc(var(--safe-t) + 8px) 16px 0', position: 'relative', zIndex: 5}} role="status">
      <Icon name="lock" size={20}/>
      <span className="grow">Сеанс завершён. Дневник открыт с устройства, новые записи сохранятся здесь и отправятся после входа.</span>
      <button className="btn sm ink" onClick={() => setOpen(true)}>Войти</button>
    </div>
    {open && <Sheet title="Вход в Gym" onClose={() => setOpen(false)}>
      <div className="col gap4"><GoogleButton onError={setError}/>{error && <p className="banner bad" role="alert">{error}</p>}</div>
    </Sheet>}
  </>
}

function Screens() {
  const route = useRoute()
  const {store} = useApp()
  const version = useSyncExternalStore(store.subscribe, store.getVersion)
  const hasLive = useMemo(() => !!activeWorkout(store), [store, version])
  const {verified} = useApp()
  const online = useSyncExternalStore(
    listener => { window.addEventListener('online', listener); window.addEventListener('offline', listener); return () => { window.removeEventListener('online', listener); window.removeEventListener('offline', listener) } },
    () => navigator.onLine)
  const [head, id] = [route.parts[0] || '', route.parts[1]]
  const tab = TABS.findIndex(item => item.match.includes(head))
  const live = head === 'live'
  useEffect(() => { document.documentElement.classList.toggle('live', live) }, [live])
  let screen: ReactNode
  switch (head) {
    case '': screen = <Today/>; break
    case 'live': screen = <Live/>; break
    case 'workout': screen = <WorkoutView id={id}/>; break
    case 'plans': screen = id ? <PlanEditor id={id}/> : <Plans/>; break
    case 'library': screen = <Library/>; break
    case 'progress': screen = <Progress/>; break
    case 'exercise': screen = <ExerciseStats id={id}/>; break
    case 'history': screen = <History/>; break
    case 'muscles': screen = <Muscles/>; break
    case 'body': screen = <BodyScreen/>; break
    case 'photos': screen = <Photos/>; break
    case 'nutrition': screen = <Nutrition/>; break
    case 'insights': screen = <Insights/>; break
    case 'profile': screen = <Profile/>; break
    case 'settings': screen = <Settings/>; break
    case 'backup': screen = <Backup/>; break
    default: screen = <Today/>
  }
  const content = <Boundary name={route.path}><Suspense fallback={<Loading/>}>{screen}</Suspense></Boundary>
  if (live) return content
  return <Shell tab={tab} hasLive={hasLive}>
    <div className="grow">
      {!verified && online && <Reauth/>}
      <UpdateBanner/>
      {head === '' && <InstallHint/>}
      {content}
      <WhatsNew/>
    </div>
  </Shell>
}

// Новая версия уже скачана: перезагрузка только по нажатию, чтобы не оборвать тренировку.
function UpdateBanner() {
  const ready = useUpdateReady()
  const [hidden, setHidden] = useState(false)
  if (!ready || hidden) return null
  return <div className="banner info update-banner" role="status">
    <Icon name="refresh" size={20}/>
    <div className="grow">Доступна новая версия Gym. Записанные подходы сохранятся.</div>
    <button className="btn sm primary" onClick={applyUpdate}>Обновить</button>
    <button className="icon-btn" aria-label="Позже" onClick={() => setHidden(true)}><Icon name="close" size={18}/></button>
  </div>
}

function ThemeSync() {
  const appearance = usePref('appearance')
  const status = useSync()
  const {verified} = useApp()
  // Состояние сохранения на корневом элементе: его видят стили и автотесты на любом экране.
  useEffect(() => { document.documentElement.dataset.sync = verified ? status.state : 'expired' }, [status.state, verified])
  useEffect(() => {
    const theme = appearance.theme
    if (theme === 'light' || theme === 'dark') { document.documentElement.dataset.theme = theme; localStorage.setItem('gym4:theme', theme) }
    else if (theme === 'auto') { delete document.documentElement.dataset.theme; localStorage.removeItem('gym4:theme') }
  }, [appearance.theme])
  return null
}

export default function App() {
  const session = useSession()
  useEffect(() => {
    const wake = () => { if (document.visibilityState === 'visible') void recheck() }
    document.addEventListener('visibilitychange', wake)
    window.addEventListener('online', wake)
    return () => { document.removeEventListener('visibilitychange', wake); window.removeEventListener('online', wake) }
  }, [])
  const value = useMemo<AppValue | null>(() => session.phase === 'ready' && session.store && session.sync && session.user
    ? {store: session.store, sync: session.sync, user: session.user, verified: session.verified} : null,
    [session])
  if (session.phase === 'loading') return <Loading/>
  if (!value) return <Auth error={session.error}/>
  // key по пользователю: при смене аккаунта всё состояние интерфейса создаётся заново.
  return <AppContext.Provider value={value} key={value.user.id}>
    <ThemeSync/>
    <Screens/>
    <Toasts/>
  </AppContext.Provider>
}
