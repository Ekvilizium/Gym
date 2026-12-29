// Таймер отдыха. Хранится время окончания, а не «сколько осталось»: после блокировки экрана,
// сворачивания или перезагрузки страницы остаток пересчитывается от часов устройства.
import {useEffect, useSyncExternalStore} from 'react'
import {remindRest} from './push'

export type Rest = {end: number; total: number; workout: string; fired?: boolean}
const KEY = (account: string) => 'gym4:rest:' + account
const listeners = new Set<() => void>()
let cache: {key: string; raw: string | null; value: Rest | null} = {key: '', raw: null, value: null}

function read(account: string): Rest | null {
  const key = KEY(account)
  let raw: string | null = null
  try { raw = localStorage.getItem(key) } catch { /* хранилище недоступно */ }
  if (cache.key === key && cache.raw === raw) return cache.value
  let value: Rest | null = null
  try {
    const parsed = raw ? JSON.parse(raw) : null
    if (parsed && Number.isFinite(parsed.end) && Number.isFinite(parsed.total)) value = parsed
  } catch { /* повреждённое значение — таймера нет */ }
  cache = {key, raw, value}
  return value
}
function writeRest(account: string, value: Rest | null) {
  try {
    if (value) localStorage.setItem(KEY(account), JSON.stringify(value))
    else localStorage.removeItem(KEY(account))
  } catch { /* таймер проживёт до перезагрузки */ }
  cache = {key: KEY(account), raw: value ? JSON.stringify(value) : null, value}
  listeners.forEach(listener => listener())
}
export const remaining = (end: number, now = Date.now()) => Math.max(0, Math.ceil((end - now) / 1000))

export const startRest = (account: string, workout: string, seconds: number, hint?: string) => {
  primeSound()
  const end = Date.now() + seconds * 1000
  writeRest(account, seconds > 0 ? {end, total: seconds, workout} : null)
  // Сигнал на заблокированный экран отправит сервер (если уведомления включены на этом устройстве).
  remindRest(seconds > 0 ? end : null, hint)
}
export const stopRest = (account: string) => {
  const running = read(account)
  writeRest(account, null)
  if (running && !running.fired && running.end > Date.now()) remindRest(null)
}
export function adjustRest(account: string, delta: number) {
  const rest = read(account)
  if (!rest) return
  primeSound()
  const end = Math.max(Date.now(), rest.end + delta * 1000)
  writeRest(account, {...rest, end, total: Math.max(rest.total + delta, 1), fired: false})
  remindRest(end > Date.now() ? end : null)
}
export const getRest = read

// Звук. Safari на iPhone разрешает звук только после касания, поэтому общий аудиоконтекст создаётся и
// «будится» в момент, когда пользователь запускает или сдвигает отдых; сам сигнал потом играет без касания.
// Вибрации в Safari нет вовсе; беззвучный режим iPhone глушит и этот сигнал — поэтому конец отдыха всегда виден на экране.
let audio: AudioContext | null = null
export function primeSound() {
  try {
    const Ctx = window.AudioContext || (window as unknown as {webkitAudioContext: typeof AudioContext}).webkitAudioContext
    if (!Ctx) return
    audio ??= new Ctx()
    if (audio.state !== 'running') void audio.resume().catch(() => {})
  } catch { /* звук недоступен */ }
}

/** Сигнал конца отдыха: два коротких тона и вибрация (где она есть). Работает, пока приложение на экране. */
function signal() {
  try { navigator.vibrate?.([200, 100, 200]) } catch { /* нет вибрации */ }
  try {
    primeSound()
    const ctx = audio
    if (!ctx || ctx.state !== 'running') return
    for (const [at, hz] of [[0, 660], [0.22, 880]] as const) {
      const osc = ctx.createOscillator(), gain = ctx.createGain(), t = ctx.currentTime + at
      osc.frequency.value = hz; gain.gain.setValueAtTime(0.0001, t)
      gain.gain.exponentialRampToValueAtTime(0.3, t + 0.02)
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.18)
      osc.connect(gain).connect(ctx.destination); osc.start(t); osc.stop(t + 0.2)
    }
  } catch { /* звук заблокирован браузером */ }
}

let now = Date.now()
/** Остаток отдыха в секундах; тикает сам и пересчитывается при возвращении в приложение. */
export function useRest(account: string, sound = true) {
  const rest = useSyncExternalStore(
    listener => { listeners.add(listener); return () => { listeners.delete(listener) } },
    () => read(account))
  const clock = useSyncExternalStore(
    listener => {
      const tick = () => { now = Date.now(); listener() }
      const timer = setInterval(tick, 250)
      const events = ['pageshow', 'focus', 'storage'] as const
      events.forEach(name => window.addEventListener(name, tick))
      document.addEventListener('visibilitychange', tick)
      return () => { clearInterval(timer); events.forEach(name => window.removeEventListener(name, tick)); document.removeEventListener('visibilitychange', tick) }
    },
    () => (rest ? Math.floor(now / 250) : 0))
  void clock
  const left = rest ? remaining(rest.end) : 0
  const over = !!rest && left === 0
  useEffect(() => {
    if (!rest || !over || rest.fired) return
    writeRest(account, {...rest, fired: true})
    // Сигналим только если отдых закончился «на глазах», а не час назад при закрытом приложении.
    if (sound && Date.now() - rest.end < 3000 && document.visibilityState === 'visible') signal()
  }, [account, rest, over, sound])
  return {rest, left, over, progress: rest ? 1 - left / rest.total : 0}
}
