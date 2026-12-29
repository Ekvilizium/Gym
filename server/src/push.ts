// Напоминание об окончании отдыха системным уведомлением (Web Push).
// На iPhone страница не может ни вибрировать, ни играть звук при заблокированном экране, поэтому сигнал отправляет
// сервер: клиент при запуске отдыха сообщает время окончания и свою подписку, сервер в этот момент шлёт уведомление.
// Подписки нигде не хранятся: они приходят с каждым запросом и живут в памяти до срабатывания таймера.
// После перезапуска API неотправленные напоминания теряются (отдых длится минуты; перезапуск — только при выпуске).
import webpush from 'web-push'

export type Subscription = {endpoint: string; keys: {p256dh: string; auth: string}}
type Reminder = {timer: NodeJS.Timeout}

// Сервер сам ходит по адресу подписки, поэтому адрес ограничен известными службами доставки уведомлений.
const HOSTS = [/\.push\.apple\.com$/, /^fcm\.googleapis\.com$/, /^updates\.push\.services\.mozilla\.com$/, /\.notify\.windows\.com$/]
export function validSubscription(value: unknown): value is Subscription {
  const sub = value as Subscription | null
  if (!sub || typeof sub.endpoint !== 'string' || sub.endpoint.length > 1000) return false
  if (!sub.keys || typeof sub.keys.p256dh !== 'string' || typeof sub.keys.auth !== 'string') return false
  if (sub.keys.p256dh.length > 200 || sub.keys.auth.length > 100) return false
  try {
    const url = new URL(sub.endpoint)
    return url.protocol === 'https:' && !url.port && HOSTS.some(host => host.test(url.hostname))
  } catch { return false }
}

export const MAX_DELAY = 2 * 60 * 60 * 1000
const PER_USER = 4

export function createPush(options: {publicKey: string; privateKey: string; subject: string},
  send: (sub: Subscription, payload: string) => Promise<unknown> = (sub, payload) =>
    webpush.sendNotification(sub, payload, {TTL: 120, urgency: 'high',
      vapidDetails: {subject: options.subject, publicKey: options.publicKey, privateKey: options.privateKey}})) {
  const enabled = !!options.publicKey && !!options.privateKey
  const pending = new Map<string, Map<string, Reminder>>()
  const cancel = (owner: string, id: string) => {
    const mine = pending.get(owner)
    const reminder = mine?.get(id)
    if (!reminder) return false
    clearTimeout(reminder.timer); mine!.delete(id)
    if (!mine!.size) pending.delete(owner)
    return true
  }
  return {
    enabled,
    key: enabled ? options.publicKey : null,
    cancel,
    /** Ставит (или заменяет) напоминание. Возвращает false, если уведомления не настроены или лимит исчерпан. */
    remind(owner: string, id: string, at: number, sub: Subscription, message: {title: string; body: string}) {
      if (!enabled) return false
      cancel(owner, id)
      const mine = pending.get(owner) ?? new Map<string, Reminder>()
      if (mine.size >= PER_USER) return false
      const delay = Math.min(Math.max(at - Date.now(), 0), MAX_DELAY)
      const timer = setTimeout(() => {
        cancel(owner, id)
        send(sub, JSON.stringify({...message, tag: id})).catch((error: {statusCode?: number}) => console.error('push', error?.statusCode || 'error'))
      }, delay)
      timer.unref()
      mine.set(id, {timer}); pending.set(owner, mine)
      return true
    },
    size: () => [...pending.values()].reduce((sum, mine) => sum + mine.size, 0),
    close() { for (const mine of pending.values()) for (const reminder of mine.values()) clearTimeout(reminder.timer); pending.clear() },
  }
}
export type Push = ReturnType<typeof createPush>
