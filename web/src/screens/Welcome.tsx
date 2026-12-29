// Разовые сообщения оболочки: «что нового» после обновления и подсказка установки на iPhone.
import {lazy, Suspense, useEffect, useState} from 'react'
import {request} from '../data/api'
import {useApp} from '../data/hooks'
import {Icon} from '../ui/icons'
import {isIOS} from './download'

const ReleasesSheet = lazy(() => import('./Releases').then(module => ({default: module.ReleasesSheet})))
/** Номер сборки с заметными изменениями. Увеличивается вместе с новой записью в Releases.tsx. */
export const RELEASE = 300000

/** «Что нового» показывается один раз и только тем, кто уже пользовался прежней версией. */
export function WhatsNew() {
  const {user, store, verified} = useApp()
  const key = 'gym4:release:' + user.id
  const [open, setOpen] = useState(false)
  useEffect(() => {
    let seen = user.release
    try { seen = Math.max(seen, Number(localStorage.getItem(key)) || 0) } catch { /* хранилище недоступно */ }
    if (seen >= RELEASE) return
    const returning = seen > 0 || store.list('workout').length > 0
    if (returning) setOpen(true)
    else mark()
  }, [user.id])                                         // eslint-disable-line react-hooks/exhaustive-deps
  const mark = () => {
    try { localStorage.setItem(key, String(RELEASE)) } catch { /* не критично */ }
    if (verified) void request('release', {release: RELEASE}).catch(() => {})
  }
  if (!open) return null
  return <Suspense fallback={null}><ReleasesSheet latestOnly onClose={() => { setOpen(false); mark() }}/></Suspense>
}

const standalone = () => window.matchMedia('(display-mode: standalone)').matches || (navigator as {standalone?: boolean}).standalone === true

/** Safari на iPhone стирает данные сайтов, которыми не пользовались неделю; установленное приложение — нет.
    Поэтому на iPhone прямо советуем добавить Gym на экран «Домой». */
export function InstallHint() {
  const [hidden, setHidden] = useState(() => { try { return localStorage.getItem('gym4:install-hint') === '1' } catch { return true } })
  if (hidden || !isIOS() || standalone()) return null
  const close = () => { setHidden(true); try { localStorage.setItem('gym4:install-hint', '1') } catch { /* не критично */ } }
  return <div className="banner info" role="note" style={{margin: 'calc(var(--safe-t) + 12px) 16px 0', alignItems: 'center'}}>
    <Icon name="share" size={20}/>
    <div className="grow"><b>Добавь Gym на экран «Домой»</b><br/>Нажми «Поделиться» в Safari, затем «На экран "Домой"». Так дневник открывается без сети и Safari не очищает его.</div>
    <button className="icon-btn" aria-label="Скрыть подсказку" onClick={close}><Icon name="close" size={18}/></button>
  </div>
}
