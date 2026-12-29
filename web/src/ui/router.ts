// Маршрутизатор на History API: системная кнопка «Назад» возвращает на предыдущий экран,
// а не выходит из приложения. Путь хранится в hash — работает при любом размещении статики.
import {useSyncExternalStore} from 'react'

export type Route = {path: string; parts: string[]; query: URLSearchParams}
const parse = (): Route => {
  const raw = location.hash.replace(/^#\/?/, '')
  const [path, search = ''] = raw.split('?')
  return {path: '/' + path, parts: path.split('/').filter(Boolean).map(decodeURIComponent), query: new URLSearchParams(search)}
}
let current = parse()
const listeners = new Set<() => void>()
window.addEventListener('hashchange', () => { current = parse(); listeners.forEach(listener => listener()) })

export const useRoute = () => useSyncExternalStore(listener => { listeners.add(listener); return () => { listeners.delete(listener) } }, () => current)
export const getRoute = () => current
/** Страж перехода: экран с несохранёнными правками может задержать уход (вернув false) и спросить пользователя.
    Затем он сам вызывает go(path, {force: true}). Одновременно действует один страж. */
let guard: ((path: string) => boolean) | null = null
export function setGuard(next: ((path: string) => boolean) | null) { guard = next }

export function go(path: string, {replace = false, force = false} = {}) {
  const target = '#' + (path.startsWith('/') ? path : '/' + path)
  if (location.hash === target) return
  if (!force && guard && !guard(path)) return
  if (replace) history.replaceState(null, '', target)
  else history.pushState(null, '', target)
  current = parse()
  window.scrollTo(0, 0)
  listeners.forEach(listener => listener())
}
/** Назад по истории; если истории нет (открыли по прямой ссылке) — на запасной путь. */
export function back(fallback = '/') {
  if (history.length > 1 && document.referrer !== '' || history.state !== null || window.history.length > 2) history.back()
  else go(fallback, {replace: true})
}
