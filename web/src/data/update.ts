// Обновление приложения: новая версия скачивается в фоне и ждёт, пока пользователь сам нажмёт «Обновить».
// Перезагрузка без спроса запрещена — она оборвала бы запись подхода.
import {useSyncExternalStore} from 'react'

let waiting: ServiceWorker | null = null
let reloading = false
const listeners = new Set<() => void>()
const emit = () => listeners.forEach(listener => listener())

const watch = (registration: ServiceWorkerRegistration) => {
  const settle = (worker: ServiceWorker | null) => {
    if (!worker) return
    const check = () => { if (worker.state === 'installed' && navigator.serviceWorker.controller) { waiting = worker; emit() } }
    check(); worker.addEventListener('statechange', check)
  }
  settle(registration.waiting)
  registration.addEventListener('updatefound', () => settle(registration.installing))
}

export function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return
  let checked = Date.now()
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').then(registration => {
      watch(registration)
      // Долго открытое приложение само проверяет обновление — не чаще раза в час и только когда его видно.
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState !== 'visible' || Date.now() - checked < 36e5) return
        checked = Date.now(); void registration.update().catch(() => {})
      })
    }).catch(() => {})
  })
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!reloading) return
    location.reload()
  })
}

export function applyUpdate() {
  if (!waiting) return
  reloading = true
  waiting.postMessage('update')
}

export const useUpdateReady = () => useSyncExternalStore(listener => { listeners.add(listener); return () => { listeners.delete(listener) } }, () => waiting !== null)
