// Сохранение файла на устройство и общие мелочи экранов профиля.
import {useSyncExternalStore} from 'react'

/** iPhone / iPad (включая iPadOS, который представляется как Mac). */
export const isIOS = () => /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)

export function download(name: string, content: Blob | string, type = 'application/json') {
  const blob = typeof content === 'string' ? new Blob([content], {type}) : content
  // На iPhone ссылка «скачать» в установленном приложении открывает файл поверх экрана без понятного выхода.
  // Системное «Поделиться» даёт «Сохранить в Файлы», AirDrop и почту.
  if (isIOS() && navigator.canShare) {
    const file = new File([blob], name, {type: blob.type || type})
    if (navigator.canShare({files: [file]})) { void navigator.share({files: [file]}).catch(() => {}); return }
  }
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url; link.download = name
  document.body.append(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 30_000)
}

const subscribe = (listener: () => void) => {
  window.addEventListener('online', listener); window.addEventListener('offline', listener)
  return () => { window.removeEventListener('online', listener); window.removeEventListener('offline', listener) }
}
export const useOnline = () => useSyncExternalStore(subscribe, () => navigator.onLine)

const moment = new Intl.DateTimeFormat('ru-RU', {day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit'})
const clock = new Intl.DateTimeFormat('ru-RU', {hour: '2-digit', minute: '2-digit'})
/** «сегодня в 14:05», «вчера в 9:30», «12 декабря, 18:40». */
export function fmtMoment(ms: number | string | undefined, now = Date.now()) {
  const stamp = typeof ms === 'string' ? Date.parse(ms) : ms
  if (!stamp || !Number.isFinite(stamp)) return '—'
  const start = (t: number) => new Date(t).setHours(0, 0, 0, 0)
  const days = Math.round((start(now) - start(stamp)) / 86400000)
  if (days === 0) return 'сегодня в ' + clock.format(stamp)
  if (days === 1) return 'вчера в ' + clock.format(stamp)
  return moment.format(stamp)
}
