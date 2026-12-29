import {useEffect, useRef, useState} from 'react'
import {api} from '../data/api'
import {applyUpdate, useUpdateReady} from '../data/update'
import {signIn} from '../data/session'
import {plateColor} from '../ui/kit'

declare global {
  interface Window { google?: {accounts: {id: {
    initialize(options: {client_id: string; nonce: string; callback: (response: {credential?: string}) => void; use_fedcm_for_prompt?: boolean; ux_mode?: string; login_uri?: string}): void
    renderButton(element: HTMLElement, options: Record<string, unknown>): void
  }}} }
}
/** Приложение запущено с экрана «Домой» (отдельное окно без адресной строки). */
export const standalone = () => {
  try { return window.matchMedia('(display-mode: standalone)').matches || (navigator as Navigator & {standalone?: boolean}).standalone === true } catch { return false }
}
let script: Promise<void> | undefined
const loadGoogle = () => script ||= new Promise<void>((resolve, reject) => {
  const tag = document.createElement('script')
  tag.src = 'https://accounts.google.com/gsi/client'; tag.async = true
  tag.onload = () => resolve(); tag.onerror = () => { script = undefined; reject(new Error('script')) }
  document.head.append(tag)
})

/** Кнопка входа Google. Одноразовый nonce привязывает токен к этой вкладке. */
export function GoogleButton({onError}: {onError: (message: string) => void}) {
  const slot = useRef<HTMLDivElement>(null)
  const [state, setState] = useState<'loading' | 'ready' | 'off'>('loading')
  const [attempt, setAttempt] = useState(0)
  // Не получилось (нет сети, сервер недоступен) — пробуем снова, когда сеть вернулась, или по кнопке.
  useEffect(() => {
    if (state !== 'off') return
    const retry = () => { setState('loading'); setAttempt(n => n + 1) }
    window.addEventListener('online', retry)
    return () => window.removeEventListener('online', retry)
  }, [state])
  useEffect(() => {
    let alive = true
    void (async () => {
      try {
        const config = await api.config()
        if (!config.configured || !config.clientId || !config.nonce) { if (alive) setState('off'); return }
        await loadGoogle()
        if (!alive || !slot.current || !window.google) return
        window.google.accounts.id.initialize({
          client_id: config.clientId, nonce: config.nonce,
          // В приложении, установленном на экран «Домой», всплывающее окно Google не может вернуть ответ странице.
          // Там вход идёт переадресацией: Google возвращает токен серверу, сервер — обратно в приложение.
          ...(standalone() ? {ux_mode: 'redirect', login_uri: location.origin + '/api/google/redirect'} : {}),
          callback: response => {
            if (!response.credential) return onError('Google не вернул подтверждение. Попробуй ещё раз.')
            signIn(response.credential).catch(error => onError(error instanceof Error ? error.message : 'Не удалось войти.'))
          },
        })
        window.google.accounts.id.renderButton(slot.current, {
          type: 'standard', theme: 'outline', size: 'large', shape: 'pill', text: 'signin_with', locale: 'ru',
          width: Math.min(360, slot.current.clientWidth || 320),
        })
        setState('ready')
      } catch {
        if (alive) { setState('off'); onError(navigator.onLine ? 'Не удалось связаться с сервером входа. Обнови страницу.' : 'Нет интернета. Для первого входа нужна сеть.') }
      }
    })()
    return () => { alive = false }
  }, [onError, attempt])
  return <>
    {state === 'off' && <button className="btn" onClick={() => { setState('loading'); setAttempt(n => n + 1) }}>Повторить</button>}
    {state === 'loading' && <div className="skeleton" style={{height: 44, width: 260, borderRadius: 22}} aria-label="Загружаем вход"/>}
    {/* color-scheme: light — иначе в тёмной теме браузер рисует под iframe Google белую подложку */}
    <div className="google-slot" ref={slot} hidden={state !== 'ready'}/>
  </>
}

export default function Auth({error: initial}: {error?: string}) {
  const [error, setError] = useState(initial || '')
  // На экране входа прерывать нечего, поэтому скачанная новая версия применяется сразу, без кнопки «Обновить».
  const update = useUpdateReady()
  useEffect(() => { if (update) applyUpdate() }, [update])
  return <main className="auth">
    <div>
      <div className="auth-plates" aria-hidden="true">
        {[25, 20, 15, 10, 5, 2.5, 1.25].map((kg, i) => <i key={kg} style={{background: plateColor(kg), height: 120 - i * 14}}/>)}
      </div>
      <h1 className="auth-mark">GYM</h1>
      <p className="lead muted mt4" style={{maxWidth: 420}}>Дневник тренировок. Записывай подходы одним касанием, следи за рабочими весами и рекордами — в зале и без интернета.</p>
    </div>
    <div className="col gap4 mt8">
      <GoogleButton onError={setError}/>
      {error && <p className="banner bad" role="alert">{error}</p>}
      <p className="caption">Вход через Google нужен, чтобы дневник хранился на сервере и был доступен на всех твоих устройствах. Пароль от Google приложению не передаётся.</p>
    </div>
  </main>
}
