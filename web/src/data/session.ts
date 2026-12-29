// Сеанс пользователя: кто вошёл, его локальная база и синхронизация.
// Приложение открывается с устройства сразу, не дожидаясь сервера: последний вошедший
// пользователь запоминается, а проверка сессии идёт в фоне. Так тренировка доступна без сети.
import {plural, toast} from '../ui/kit'
// Каталог упражнений и перенос старого дневника подгружаются отдельно: экрану входа они не нужны.
const exercises = () => import('../domain/exerciseDatabase')
import {api, type User} from './api'
import {deleteDb} from './db'
import {Store} from './store'
import {ApiError, Sync} from './sync'

const REMEMBER = 'gym4:user'
const LOGOUT = 'gym4:logout'
export type Phase = 'loading' | 'guest' | 'ready'
export type Session = {phase: Phase; user?: User; store?: Store; sync?: Sync; error?: string; verified: boolean}

let state: Session = {phase: 'loading', verified: false}
const listeners = new Set<() => void>()
const set = (next: Session) => { state = next; for (const listener of [...listeners]) listener() }
export const subscribeSession = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener) } }
export const getSession = () => state

function remembered(): User | undefined {
  try {
    const user = JSON.parse(localStorage.getItem(REMEMBER) || 'null')
    return user && typeof user.id === 'string' && typeof user.email === 'string' ? user : undefined
  } catch { return undefined }
}

async function wire(store: Store) {
  const {setPersonal} = await exercises()
  const refresh = () => setPersonal(store.list('exercise').map(({id, data}) => ({id, ...data})))
  refresh()
  let seen = store.list('exercise')
  store.subscribe(() => { const next = store.list('exercise'); if (next !== seen) { seen = next; refresh() } })
}

async function open(user: User, verified: boolean) {
  if (state.store && state.user?.id === user.id) {
    const was = state.verified
    set({...state, user, verified: verified || was, error: undefined})
    localStorage.setItem(REMEMBER, JSON.stringify(user))
    if (verified && !was) void state.sync?.run()          // вход подтверждён заново — досылаем накопленное
    return
  }
  state.sync?.stop(); state.store?.close()
  const store = await Store.open(user.id)
  await wire(store)
  const sync = new Sync(store, api)
  let adopted = false
  sync.subscribe(() => {
    // После первой успешной сверки с сервером переносим дневник версии 29, если он есть.
    if (!adopted && sync.getStatus().state === 'synced') {
      adopted = true
      void import('./migrate').then(module => module.adoptLegacy(store, user.id)).then(count => { if (count) toast(`Перенесено из прежней версии: ${count} ${plural(count, 'тренировка', 'тренировки', 'тренировок')}`) }).catch(() => {})
    }
    // Сервер сообщил, что сессия закончилась: дневник остаётся на устройстве, но нужен повторный вход.
    if (sync.getStatus().state === 'expired' && state.verified) set({...state, verified: false})
  })
  localStorage.setItem(REMEMBER, JSON.stringify(user))
  // Просим браузер не вытеснять дневник при нехватке места (на iPhone действует для установленного приложения).
  void navigator.storage?.persist?.().catch(() => {})
  set({phase: 'ready', user, store, sync, verified})
  if (verified) void sync.run()
}

export async function startSession() {
  let leaving = false
  try { leaving = localStorage.getItem(LOGOUT) === '1' } catch { /* хранилище недоступно */ }
  if (leaving) {
    try { await api.logout(); localStorage.removeItem(LOGOUT) }
    catch { set({phase: 'guest', verified: false, error: 'Нет связи с сервером. Проверь интернет.'}); return }
  }
  const cached = remembered()
  if (cached) await open(cached, false).catch(() => {})
  // Возврат от Google после входа переадресацией (приложение на экране «Домой»): сервер отложил токен в cookie,
  // здесь он подтверждается. Метка убирается из адреса сразу, чтобы перезагрузка не повторяла попытку.
  let returned = ''
  try {
    returned = new URLSearchParams(location.search).get('signin') || ''
    if (returned) history.replaceState(history.state, '', location.pathname + location.hash)
  } catch { /* адрес недоступен */ }
  if (returned === '1') {
    try { await open(await api.google(), true); return }
    catch (error) { if (!cached) { set({phase: 'guest', verified: false, error: error instanceof ApiError ? error.message : 'Не удалось завершить вход. Попробуй ещё раз.'}); return } }
  }
  if (returned === 'failed' && !cached) { set({phase: 'guest', verified: false, error: 'Google не подтвердил вход. Попробуй ещё раз.'}); return }
  try {
    const user = await api.me()
    if (user) await open(user, true)
    else if (cached) set({...state, verified: false})   // сессия истекла: показываем дневник и просим войти
    else set({phase: 'guest', verified: false})
  } catch (error) {
    // Нет сети или сервер недоступен. С локальной базой работаем дальше, без неё — экран входа.
    if (!cached) set({phase: 'guest', verified: false, error: error instanceof ApiError ? error.message : 'Нет связи с сервером. Проверь интернет.'})
  }
}

export async function signIn(credential: string) {
  const user = await api.google(credential)
  await open(user, true)
}

/** Повторная проверка сессии — при возвращении в приложение и появлении сети. */
export async function recheck() {
  if (state.phase !== 'ready') return
  try {
    const user = await api.me()
    if (user && user.id === state.user?.id) { if (!state.verified) set({...state, verified: true}); void state.sync?.run() }
    else if (user) await open(user, true)
    else set({...state, verified: false})
  } catch { /* офлайн — остаёмся как есть */ }
}

export async function signOut({wipe = false} = {}) {
  const account = state.user?.id
  // Без сети сервер о выходе не узнает. Запоминаем это: при следующем открытии сначала завершим сеанс на сервере,
  // иначе приложение само вошло бы обратно по ещё живой cookie.
  try { await api.logout(); localStorage.removeItem(LOGOUT) } catch { try { localStorage.setItem(LOGOUT, '1') } catch { /* не критично */ } }
  state.sync?.stop(); await state.store?.flush(); state.store?.close()
  localStorage.removeItem(REMEMBER)
  if (wipe && account) {
    await deleteDb(account)
    try { localStorage.removeItem('gym4:wal:' + account) } catch { /* не критично */ }
  }
  ;(await exercises()).setPersonal([])
  set({phase: 'guest', verified: false})
}
