import {lazy, Suspense} from 'react'
import {useSession} from './data/hooks'
import Auth from './screens/Auth'

// Оболочка дневника (навигация, экраны, каталог упражнений) — отдельная часть: экран входа открывается без неё.
const load = () => import('./Shell')
const Shell = lazy(load)
/** Начать загрузку оболочки заранее, не дожидаясь ответа сервера о сессии. */
export const preloadShell = () => { void load().catch(() => {}) }

const Loading = () => <div className="page" role="status" aria-busy="true" aria-label="Загрузка">
  <div className="skeleton" style={{height: 34, width: '55%'}}/>
  <div className="skeleton mt6" style={{height: 220}}/>
  <div className="skeleton mt4" style={{height: 90}}/>
</div>

export default function App() {
  const session = useSession()
  if (session.phase === 'loading') return <Loading/>
  if (session.phase !== 'ready' || !session.store) return <Auth error={session.error}/>
  return <Suspense fallback={<Loading/>}><Shell/></Suspense>
}
