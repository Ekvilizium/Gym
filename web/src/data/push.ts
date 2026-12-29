// Уведомление об окончании отдыха. Страница на iPhone не может вибрировать и не играет звук при заблокированном экране,
// поэтому сигнал приходит системным уведомлением: при запуске отдыха серверу сообщается время окончания и подписка
// этого устройства. Подписка хранится только в браузере; на сервере она живёт в памяти до срабатывания.
import {useSyncExternalStore} from 'react'
import {request} from './api'

const FLAG = 'gym4:push'
export type PushState = 'unsupported' | 'install' | 'denied' | 'off' | 'on'
const listeners = new Set<() => void>()
const emit = () => listeners.forEach(listener => listener())

const supported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window
const isIOS = () => /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
const flag = () => { try { return localStorage.getItem(FLAG) === '1' } catch { return false } }

export function pushState(): PushState {
  // На iPhone уведомления доступны только приложению, установленному на экран «Домой».
  if (!supported()) return isIOS() ? 'install' : 'unsupported'
  if (Notification.permission === 'denied') return 'denied'
  return flag() && Notification.permission === 'granted' ? 'on' : 'off'
}
export const usePushState = () => useSyncExternalStore(listener => { listeners.add(listener); return () => { listeners.delete(listener) } }, pushState)

const bytes = (base64: string) => Uint8Array.from(atob(base64.replace(/-/g, '+').replace(/_/g, '/')), char => char.charCodeAt(0))
let cached: PushSubscription | null | undefined
async function subscription() {
  if (cached !== undefined) return cached
  const registration = await navigator.serviceWorker.ready
  return (cached = await registration.pushManager.getSubscription())
}

/** Включает уведомления. Вызывать из обработчика касания: iPhone показывает запрос разрешения только так. */
export async function enablePush(): Promise<PushState> {
  if (!supported()) return pushState()
  const permission = await Notification.requestPermission()
  if (permission !== 'granted') { emit(); return pushState() }
  const {key} = await request<{key: string | null}>('push/key')
  if (!key) throw new Error('Уведомления на сервере не настроены.')
  const registration = await navigator.serviceWorker.ready
  cached = await registration.pushManager.getSubscription()
    ?? await registration.pushManager.subscribe({userVisibleOnly: true, applicationServerKey: bytes(key)})
  try { localStorage.setItem(FLAG, '1') } catch { /* не критично */ }
  emit()
  return pushState()
}
export async function disablePush() {
  try { localStorage.removeItem(FLAG) } catch { /* не критично */ }
  emit()
  try { await (await subscription())?.unsubscribe() } catch { /* подписка уже недействительна */ }
  cached = null
}

/** Сообщает серверу, через сколько закончится отдых (или снимает напоминание, если `at` пуст). Передаётся остаток,
 * а не момент: часы телефона и сервера могут расходиться. Ошибки не мешают тренировке. */
export function remindRest(at: number | null, body?: string) {
  if (!supported() || pushState() !== 'on') return
  void (async () => {
    try {
      if (at === null) { await request('push/remind', {id: 'rest', in: null}); return }
      const sub = await subscription()
      if (!sub) return
      await request('push/remind', {id: 'rest', in: Math.max(0, at - Date.now()), subscription: sub.toJSON(), title: 'Отдых закончился', body: body || 'Пора к следующему подходу'})
    } catch { /* нет сети — сигнал останется только на экране */ }
  })()
}

/** Убирает уведомления об отдыхе с экрана, когда приложение снова открыто. */
export function clearRestNotifications() {
  if (!supported()) return
  void navigator.serviceWorker.ready.then(registration => registration.getNotifications({tag: 'rest'}))
    .then(list => list.forEach(notification => notification.close())).catch(() => {})
}
if (typeof document !== 'undefined') document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') { clearRestNotifications(); emit() } })
