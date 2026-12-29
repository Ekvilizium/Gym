// Клиент API. Все запросы идут на тот же домен; сессия — в HttpOnly-cookie, которую код не видит.
import {ApiError, type Api, type SyncResponse} from './sync'

export type User = {id: string; email: string; name: string | null; release: number}

export async function request<T = unknown>(route: string, body: object = {}, signal?: AbortSignal): Promise<T> {
  const timeout = AbortSignal.timeout(20_000)
  const response = await fetch('/api/' + route, {
    method: 'POST', cache: 'no-store', credentials: 'same-origin',
    headers: {'Content-Type': 'application/json', 'X-Gym': '1'},
    body: JSON.stringify(body), signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
  })
  const value = await response.json().catch(() => ({}))
  if (!response.ok) throw new ApiError(response.status, value.error || 'Ошибка сервера.')
  return value as T
}

export const api: Api & {
  me(): Promise<User | null>
  config(): Promise<{configured: boolean; clientId?: string; nonce?: string}>
  /** Без аргумента — подтверждение входа, вернувшегося переадресацией: токен лежит в cookie у сервера. */
  google(credential?: string): Promise<User>
  logout(): Promise<void>
} = {
  sync: (body, signal) => request<SyncResponse>('sync', body, signal),
  async upload(id, blob, signal) {
    const response = await fetch('/api/media/' + id, {method: 'PUT', credentials: 'same-origin',
      headers: {'Content-Type': blob.type || 'image/jpeg', 'X-Gym': '1'}, body: blob, signal})
    if (!response.ok) throw new ApiError(response.status, (await response.json().catch(() => ({}))).error || 'Не удалось загрузить фото.')
  },
  me: async () => (await request<{user: User | null}>('me')).user,
  config: () => request('config'),
  google: async credential => (await request<{user: User}>('google', credential ? {credential} : {})).user,
  logout: async () => { await request('logout') },
}
export const mediaUrl = (id: string) => '/api/media/' + id
