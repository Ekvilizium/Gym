import {createContext, useContext, useMemo, useSyncExternalStore} from 'react'
import type {DataOf, Kind, PrefId, Prefs} from '../domain/types'
import type {Finished} from '../domain/metrics'
import type {User} from './api'
import {getSession, subscribeSession} from './session'
import type {Store} from './store'
import type {Sync} from './sync'

export const useSession = () => useSyncExternalStore(subscribeSession, getSession)

export type App = {store: Store; sync: Sync; user: User; verified: boolean}
export const AppContext = createContext<App | null>(null)
export function useApp() {
  const app = useContext(AppContext)
  if (!app) throw new Error('Нет контекста приложения')
  return app
}

/** Живой список записей типа. Перерисовывает компонент только при изменении этого типа. */
export function useList<K extends Kind>(kind: K) {
  const {store} = useApp()
  return useSyncExternalStore(store.subscribe, () => store.list(kind))
}
export function useRecord<K extends Kind>(kind: K, id: string | undefined) {
  const {store} = useApp()
  return useSyncExternalStore(store.subscribe, () => (id ? store.get(kind, id) : undefined)) as DataOf[K] | undefined
}
const EMPTY = Object.freeze({})
export function usePref<K extends PrefId>(id: K): Prefs[K] {
  return (useRecord('pref', id) ?? EMPTY) as Prefs[K]
}
export function setPref<K extends PrefId>(store: Store, id: K, patch: Partial<Prefs[K]>) {
  return store.put('pref', id, {...(store.get('pref', id) as Prefs[K] | undefined), ...patch} as Record<string, unknown>)
}
export function useSync() {
  const {sync} = useApp()
  return useSyncExternalStore(sync.subscribe, sync.getStatus)
}
/** Все тренировки с идентификаторами — основа аналитики. */
export function useWorkouts(): Finished[] {
  const list = useList('workout')
  // Копии версии 29 (ещё не перенесённые) в списки не попадают.
  return useMemo(() => list.filter(({data}) => Array.isArray(data.items)).map(({id, data}) => ({...data, id})), [list])
}
export function usePlans() {
  const list = useList('plan')
  return useMemo(() => list.filter(p => !p.data.versionOf).map(({id, data}) => ({...data, id})), [list])
}
