// Тестовый сервер в памяти: повторяет протокол настоящего API (ревизии, идемпотентность по mid,
// конфликты по base, лента изменений по seq, изоляция аккаунтов). Настоящий API проверяется отдельно
// интеграционными тестами на PostgreSQL (server/test) и дымовым прогоном на стенде.
import type {BrowserContext, Route} from '@playwright/test'

type Row = {kind: string; id: string; rev: number; data: unknown; seq: number; mid: string}
export type TestUser = {id: string; email: string; name: string | null; release: number}

export class FakeServer {
  users = new Map<string, TestUser>()                 // по email
  records = new Map<string, Map<string, Row>>()       // по id аккаунта
  media = new Map<string, {owner: string; type: string; body: Buffer}>()
  sessions = new Map<string, string>()                // токен → id аккаунта
  seq = 0
  /** Режимы отказа: 'down' — сервер недоступен, 'error' — 500 на синхронизацию. */
  mode: 'ok' | 'down' | 'error' = 'ok'
  syncCalls = 0

  user(email: string): TestUser {
    let user = this.users.get(email)
    if (!user) { user = {id: `00000000-0000-4000-8000-${String(this.users.size + 1).padStart(12, '0')}`, email, name: null, release: 300000}; this.users.set(email, user) }
    return user
  }
  rows(account: string) { let map = this.records.get(account); if (!map) { map = new Map(); this.records.set(account, map) } return map }
  /** Запись «с другого устройства». */
  put(account: string, kind: string, id: string, data: unknown) {
    const rows = this.rows(account), key = kind + '/' + id
    rows.set(key, {kind, id, rev: (rows.get(key)?.rev ?? 0) + 1, data, seq: ++this.seq, mid: 'other-' + this.seq})
  }
  get(account: string, kind: string, id: string) { return this.rows(account).get(kind + '/' + id) }
  list(account: string, kind: string) { return [...this.rows(account).values()].filter(row => row.kind === kind && row.data !== null) }
  /** Вход без экрана Google: выдаёт cookie сессии контексту браузера. */
  async login(context: BrowserContext, email: string, origin: string) {
    const user = this.user(email), token = 'tok-' + Math.random().toString(36).slice(2)
    this.sessions.set(token, user.id)
    await context.addCookies([{name: 'gym-test', value: token, url: origin}])
    return user
  }
  expire(account: string) { for (const [token, owner] of this.sessions) if (owner === account) this.sessions.delete(token) }

  /** Запросы напоминаний об окончании отдыха, как их прислал клиент. */
  reminders: {id: string; in: number | null; subscription?: {endpoint: string}; title?: string; body?: string}[] = []
  /** Токен, отложенный сервером после возврата от Google переадресацией. */
  pending?: string
  async attach(context: BrowserContext) {
    // Кнопка Google: настоящий скрипт недоступен в тестах, подменяем его на границе сети.
    await context.route('https://accounts.google.com/**', route => route.fulfill({contentType: 'text/javascript', body: `
      window.google = {accounts: {id: {
        initialize(options) { window.__gis = options },
        renderButton(slot) { const b = document.createElement('button'); b.textContent = 'Войти через Google'; b.dataset.test = 'google'
          b.onclick = () => window.__gis.callback({credential: JSON.stringify({sub: 'sub-' + (window.__testEmail || 'alex@example.com'), email: window.__testEmail || 'alex@example.com', nonce: window.__gis.nonce})}); slot.append(b) },
        prompt() {}, cancel() {}, disableAutoSelect() {},
      }}}`}))
    await context.route('**/api/**', route => this.handle(route, context))
  }

  private async handle(route: Route, context: BrowserContext) {
    const request = route.request(), url = new URL(request.url()), name = url.pathname.replace('/api/', '')
    if (this.mode === 'down') return route.abort('connectionfailed')
    const json = (body: unknown, status = 200) => route.fulfill({status, json: body})
    const cookies = await context.cookies(url.origin)
    const token = cookies.find(cookie => cookie.name === 'gym-test')?.value
    const account = token ? this.sessions.get(token) : undefined
    const user = account ? [...this.users.values()].find(item => item.id === account) : undefined
    if (request.method() !== 'GET' && request.headers()['x-gym'] !== '1') return json({error: 'Запрос отклонён.'}, 403)

    if (name === 'config') return json({configured: true, clientId: 'test-client', nonce: 'nonce-1'})
    if (name === 'me') return json({user: user ?? null})
    if (name === 'google') {
      // Без токена в теле — подтверждение входа, вернувшегося переадресацией: токен «лежит в cookie» (поле pending).
      const raw = request.postDataJSON().credential ?? this.pending
      this.pending = undefined
      if (!raw) return json({error: 'Google не подтвердил вход. Обнови страницу и попробуй ещё раз.'}, 401)
      const credential = JSON.parse(raw)
      if (credential.nonce !== 'nonce-1') return json({error: 'Вход не подтверждён.'}, 401)
      await this.login(context, credential.email, url.origin)
      return json({user: this.user(credential.email)})
    }
    if (!user) return json({error: 'Нужен вход.'}, 401)
    if (name === 'push/key') return json({key: 'BPtest'})
    if (name === 'push/remind') { this.reminders.push(request.postDataJSON()); return json({scheduled: true}) }
    if (name === 'logout') { this.sessions.delete(token!); return json({ok: true}) }
    if (name === 'sessions') return json({sessions: [...this.sessions].filter(([, owner]) => owner === user.id).map(([id], i) => ({id: 'session-' + i, agent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Safari', created_at: new Date().toISOString(), seen_at: new Date().toISOString(), current: id === token}))})
    if (name === 'sessions/revoke') { let revoked = 0; for (const [id, owner] of this.sessions) if (owner === user.id && id !== token) { this.sessions.delete(id); revoked++ } return json({revoked}) }
    if (name === 'release') { user.release = Number(request.postDataJSON().release) || 0; return json({ok: true}) }
    if (name === 'account/delete') { this.records.delete(user.id); this.users.delete(user.email); this.expire(user.id); return json({ok: true}) }
    if (name.startsWith('media/')) {
      const id = name.slice(6)
      if (request.method() === 'PUT') { this.media.set(id, {owner: user.id, type: request.headers()['content-type'] || 'image/jpeg', body: request.postDataBuffer() ?? Buffer.alloc(0)}); return json({ok: true}) }
      const file = this.media.get(id)
      if (!file || file.owner !== user.id) return json({error: 'Нет такого файла.'}, 404)
      if (request.method() === 'DELETE') { this.media.delete(id); return json({ok: true}) }
      return route.fulfill({status: 200, contentType: file.type, body: file.body})
    }
    if (name === 'sync') {
      this.syncCalls++
      if (this.mode === 'error') return json({error: 'Сервер временно недоступен.'}, 500)
      const body = request.postDataJSON()
      if (body.account !== user.id) return json({error: 'Аккаунт не совпадает с сессией.'}, 409)
      const rows = this.rows(user.id), applied = [], conflicts = []
      for (const change of body.push) {
        const key = change.kind + '/' + change.id, current = rows.get(key)
        if (current && current.mid === change.mid) { applied.push({kind: change.kind, id: change.id, rev: current.rev}); continue }
        if ((current?.rev ?? 0) !== change.base) { conflicts.push({kind: change.kind, id: change.id, rev: current!.rev, data: current!.data}); continue }
        const row = {kind: change.kind, id: change.id, rev: change.base + 1, data: change.data, seq: ++this.seq, mid: change.mid}
        rows.set(key, row); applied.push({kind: row.kind, id: row.id, rev: row.rev})
      }
      const feed = [...rows.values()].filter(row => row.seq > body.since).sort((a, b) => a.seq - b.seq)
      const changes = feed.slice(0, 500).map(({mid: _mid, ...row}) => row)
      return json({applied, conflicts, rejected: [], changes, more: feed.length > 500, cursor: changes.at(-1)?.seq ?? body.since})
    }
    return json({error: 'Неизвестный запрос.'}, 404)
  }
}
