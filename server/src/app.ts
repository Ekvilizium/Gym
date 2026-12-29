import Fastify, {type FastifyReply, type FastifyRequest} from 'fastify'
import cookie from '@fastify/cookie'
import rateLimit from '@fastify/rate-limit'
import pg from 'pg'
import {OAuth2Client} from 'google-auth-library'
import {createHash, randomBytes, randomUUID} from 'node:crypto'
import {createReadStream} from 'node:fs'
import {mkdir, rename, rm, stat, writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import type {Config} from './config.ts'
import {createPush, MAX_DELAY, validSubscription, type Subscription} from './push.ts'
import {isUuid, parseChange, type Change} from './validate.ts'

const COOKIE = '__Host-gym'
const CHALLENGE = '__Host-gym-challenge'
// Токен Google, пришедший переадресацией (вход в приложении, установленном на экран «Домой»). Живёт две минуты,
// скрипту недоступен; сессией становится только после проверки nonce в /api/google.
const PENDING = '__Host-gym-pending'
const REDIRECT = '/api/google/redirect'
const PAGE = 500
const digest = (value: string | undefined) => createHash('sha256').update(value || '').digest('hex')

type User = {id: string; email: string; name: string | null; release: number}
type Verified = {sub: string; email: string; name?: string}
declare module 'fastify' {
  interface FastifyRequest { user?: User; sessionHash?: string }
}

/** Определяет тип изображения по сигнатуре: заголовку Content-Type клиента не доверяем. */
export function sniff(buf: Buffer) {
  if (buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg'
  if (buf.length > 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png'
  if (buf.length > 12 && buf.toString('latin1', 0, 4) === 'RIFF' && buf.toString('latin1', 8, 12) === 'WEBP') return 'image/webp'
  return null
}

export async function buildApp(config: Config, hooks: {pushSend?: (sub: Subscription, payload: string) => Promise<unknown>} = {}) {
  const db = new pg.Pool({host: config.dbSocket, database: config.dbName, user: config.dbUser, max: 8})
  const push = createPush({publicKey: config.vapidPublic, privateKey: config.vapidPrivate, subject: config.vapidSubject}, hooks.pushSend)
  db.on('error', error => console.error('db', (error as {code?: string}).code))

  const app = Fastify({trustProxy: '127.0.0.1', bodyLimit: 2 * 1024 * 1024, logger: false})
  await app.register(cookie)
  await app.register(rateLimit, {max: 240, timeWindow: 60_000})
  app.addContentTypeParser('application/x-www-form-urlencoded', {parseAs: 'string', bodyLimit: 16384}, (_request, body, done) => done(null, body))
  app.addContentTypeParser(['image/jpeg', 'image/png', 'image/webp'], {parseAs: 'buffer', bodyLimit: 8 * 1024 * 1024},
    (_request, body, done) => done(null, body))

  const cookieOptions = {secure: true, httpOnly: true, sameSite: 'lax' as const, path: '/'}
  const google = new OAuth2Client(config.googleClientId)

  async function verify(credential: string, nonce: string): Promise<Verified | null> {
    if (config.testVerifier) {
      // Тестовый режим: credential = JSON {sub,email,nonce}. Включается только переменной окружения.
      try {
        const p = JSON.parse(credential)
        return p.nonce === nonce && typeof p.sub === 'string' && typeof p.email === 'string' ? p : null
      } catch { return null }
    }
    try {
      // verifyIdToken проверяет подпись, audience, issuer и срок действия.
      const ticket = await google.verifyIdToken({idToken: credential, audience: config.googleClientId})
      const p = ticket.getPayload()
      if (!p?.sub || !p.email || !p.email_verified || p.nonce !== nonce) return null
      return {sub: p.sub, email: p.email, name: p.given_name || p.name}
    } catch { return null }
  }

  /** Транзакция от имени владельца: RLS видит только его строки. */
  async function asOwner<T>(owner: string, work: (client: pg.PoolClient) => Promise<T>): Promise<T> {
    const client = await db.connect()
    try {
      await client.query('begin')
      await client.query("select set_config('gym.owner', $1, true)", [owner])
      const result = await work(client)
      await client.query('commit')
      return result
    } catch (error) {
      await client.query('rollback').catch(() => {})
      throw error
    } finally { client.release() }
  }

  // ── Защита всех запросов ────────────────────────────────────────────────────────────────
  app.addHook('onRequest', async (request, reply) => {
    reply.header('Cache-Control', 'no-store')
    reply.header('X-Content-Type-Options', 'nosniff')
    const origin = request.headers.origin
    // Единственный запрос, который по замыслу приходит с чужой страницы, — возврат от Google после выбора аккаунта.
    // Он ничего не меняет в данных: только откладывает токен до проверки (см. обработчик).
    if (request.method === 'POST' && request.url.split('?')[0] === REDIRECT) {
      if (origin && origin !== 'https://accounts.google.com' && origin !== 'null' && origin !== 'https://' + request.headers.host) return reply.code(403).send({error: 'Доступ запрещён.'})
      return
    }
    if (origin && origin !== 'https://' + request.headers.host && !(config.testVerifier && origin === 'http://' + request.headers.host))
      return reply.code(403).send({error: 'Доступ запрещён.'})
    // CSRF: изменяющие запросы обязаны нести заголовок, который нельзя поставить из чужой формы.
    if (request.method !== 'GET' && request.headers['x-gym'] !== '1')
      return reply.code(403).send({error: 'Доступ запрещён.'})
  })

  app.setErrorHandler((error: {statusCode?: number; code?: string}, _request, reply) => {
    const status = error.statusCode && error.statusCode >= 400 ? error.statusCode : 500
    if (status >= 500) console.error('api', error.code || 'error')
    reply.code(status).send({
      error: status === 429 ? 'Слишком много запросов. Попробуй позже.'
        : status === 413 ? 'Слишком большой запрос.'
        : 'Не удалось выполнить запрос.',
    })
  })

  async function currentUser(request: FastifyRequest): Promise<User | undefined> {
    const token = request.cookies[COOKIE]
    if (!token) return
    const hash = digest(token)
    const {rows} = await db.query(
      `select u.id, u.email, u.name, u.release, s.expires < now() + interval '15 days' as renew
         from auth.sessions s join auth.users u on u.id = s.owner
        where s.token = $1 and s.expires > now()`, [hash])
    if (!rows[0]) return
    request.sessionHash = hash
    // Скользящее продление: активный пользователь не разлогинивается, заброшенная сессия истекает.
    if (rows[0].renew) await db.query(`update auth.sessions set expires = now() + interval '30 days', seen_at = now() where token = $1`, [hash])
    const {renew: _renew, ...user} = rows[0]
    return user
  }

  const authed = async (request: FastifyRequest, reply: FastifyReply) => {
    request.user = await currentUser(request)
    if (!request.user) return reply.code(401).send({error: 'Войди в аккаунт заново.'})
  }
  const strict = {bodyLimit: 16384, config: {rateLimit: {max: 30, timeWindow: 60_000}}}

  // ── Здоровье ────────────────────────────────────────────────────────────────────────────
  app.get('/api/health', async () => {
    await db.query('select 1')
    return {ok: true, version: config.version}
  })

  // ── Вход ────────────────────────────────────────────────────────────────────────────────
  app.post('/api/config', strict, async (_request, reply) => {
    if (!config.googleClientId && !config.testVerifier) return {configured: false}
    const seed = randomBytes(32).toString('hex')
    reply.setCookie(CHALLENGE, seed, {...cookieOptions, maxAge: 900})
    return {configured: true, clientId: config.googleClientId, nonce: digest(seed)}
  })

  // Возврат от Google в режиме переадресации (форма application/x-www-form-urlencoded: credential, g_csrf_token).
  // Сессия здесь не создаётся: токен кладётся в короткую HttpOnly-cookie, а приложение после загрузки подтверждает
  // вход обычным /api/google, где токен сверяется с одноразовым nonce этой вкладки. Чужой токен, подброшенный
  // с посторонней страницы, эту сверку не пройдёт.
  app.post(REDIRECT, strict, async (request, reply) => {
    const form = new URLSearchParams(typeof request.body === 'string' ? request.body : '')
    const credential = form.get('credential') || ''
    const sent = request.cookies.g_csrf_token
    const fail = () => reply.redirect('/?signin=failed', 303)
    if (!/^[\w-]+\.[\w-]+\.[\w-]+$/.test(credential) && !config.testVerifier) return fail()
    if (!credential || credential.length > 3500) return fail()
    if (sent && sent !== form.get('g_csrf_token')) return fail()
    reply.setCookie(PENDING, credential, {...cookieOptions, maxAge: 120})
    return reply.redirect('/?signin=1', 303)
  })

  app.post('/api/google', strict, async (request, reply) => {
    const deny = () => reply.code(401).send({error: 'Google не подтвердил вход. Обнови страницу и попробуй ещё раз.'})
    const seed = request.cookies[CHALLENGE]
    const pending = request.cookies[PENDING]
    if (pending) reply.clearCookie(PENDING, cookieOptions)
    const credential = (request.body as {credential?: unknown} | null)?.credential ?? pending
    if (!seed || typeof credential !== 'string') return deny()
    const identity = await verify(credential, digest(seed))
    if (!identity) return deny()
    const {rows: [user]} = await db.query(
      `insert into auth.users (google_sub, email, name) values ($1, $2, $3)
       on conflict (google_sub) do update set email = excluded.email, name = coalesce(auth.users.name, excluded.name)
       returning id, email, name, release`, [identity.sub, identity.email, identity.name?.slice(0, 80) || null])
    const token = randomBytes(32).toString('hex')
    await db.query('delete from auth.sessions where expires <= now() or token = $1', [digest(request.cookies[COOKIE])])
    await db.query('insert into auth.sessions (token, owner, agent) values ($1, $2, $3)',
      [digest(token), user.id, String(request.headers['user-agent'] || '').slice(0, 200)])
    reply.clearCookie(CHALLENGE, cookieOptions)
    reply.setCookie(COOKIE, token, {...cookieOptions, maxAge: config.sessionDays * 86400})
    return {user}
  })

  // ── Напоминание об окончании отдыха ──────────────────────────────────────────────────
  app.post('/api/push/key', {preHandler: authed}, async () => ({key: push.key}))
  // {id, in, subscription, title, body} — поставить через `in` миллисекунд; {id, in: null} — снять (отдых пропущен).
  // Передаётся остаток, а не момент времени: часы телефона и сервера могут расходиться.
  app.post('/api/push/remind', {preHandler: authed, bodyLimit: 4096, config: {rateLimit: {max: 120, timeWindow: 60_000}}}, async (request, reply) => {
    const body = request.body as {id?: unknown; in?: unknown; subscription?: unknown; title?: unknown; body?: unknown} | null
    const id = typeof body?.id === 'string' && /^[\w-]{1,40}$/.test(body.id) ? body.id : ''
    if (!id) return reply.code(400).send({error: 'Некорректный запрос.'})
    if (body!.in === null) return {scheduled: false, cancelled: push.cancel(request.user!.id, id)}
    const delay = body!.in
    if (typeof delay !== 'number' || !Number.isFinite(delay) || delay < 0 || delay > MAX_DELAY || !validSubscription(body!.subscription))
      return reply.code(400).send({error: 'Некорректный запрос.'})
    const text = (value: unknown, fallback: string) => (typeof value === 'string' && value.trim() ? value.trim().slice(0, 120) : fallback)
    return {scheduled: push.remind(request.user!.id, id, Date.now() + delay, body!.subscription, {title: text(body!.title, 'Отдых закончился'), body: text(body!.body, 'Пора к следующему подходу')})}
  })

  app.post('/api/me', async request => ({user: (await currentUser(request)) ?? null}))

  app.post('/api/logout', async (request, reply) => {
    await db.query('delete from auth.sessions where token = $1', [digest(request.cookies[COOKIE])])
    reply.clearCookie(COOKIE, cookieOptions)
    return {}
  })

  app.post('/api/sessions', {preHandler: authed}, async request => {
    const {rows} = await db.query(
      `select left(token, 12) as id, agent, created_at, seen_at, token = $2 as current
         from auth.sessions where owner = $1 and expires > now() order by seen_at desc`,
      [request.user!.id, request.sessionHash])
    return {sessions: rows}
  })

  app.post('/api/sessions/revoke', {preHandler: authed, ...strict}, async request => {
    // Отзыв всех остальных устройств: текущая сессия остаётся.
    const {rowCount} = await db.query('delete from auth.sessions where owner = $1 and token <> $2',
      [request.user!.id, request.sessionHash])
    return {revoked: rowCount}
  })

  app.post('/api/release', {preHandler: authed, ...strict}, async request => {
    const release = (request.body as {release?: unknown} | null)?.release
    if (typeof release !== 'number' || !Number.isSafeInteger(release) || release < 0 || release > 1_000_000)
      return {}
    await db.query('update auth.users set release = greatest(release, $1) where id = $2', [release, request.user!.id])
    return {}
  })

  // ── Синхронизация ───────────────────────────────────────────────────────────────────────
  // Запрос: {account, since, push: Change[]}. Ответ: что применено, что в конфликте, и все
  // изменения сервера после курсора since. Поле account защищает от записи в чужой аккаунт,
  // если в браузере сменился пользователь, а вкладка осталась от прежнего.
  app.post('/api/sync', {preHandler: authed}, async (request, reply) => {
    const body = request.body as {account?: unknown; since?: unknown; push?: unknown} | null
    const user = request.user!
    if (body?.account !== user.id) return reply.code(401).send({error: 'Войди в аккаунт заново.'})
    const since = typeof body.since === 'number' && Number.isSafeInteger(body.since) && body.since >= 0 ? body.since : 0
    const raw = Array.isArray(body.push) ? body.push : []
    if (raw.length > 200) return reply.code(413).send({error: 'Слишком большой запрос.'})
    const push: Change[] = []
    const rejected: {kind: unknown; id: unknown}[] = []
    for (const item of raw) {
      const change = parseChange(item)
      if (change) push.push(change)
      else rejected.push({kind: (item as {kind?: unknown})?.kind, id: (item as {id?: unknown})?.id})
    }

    return asOwner(user.id, async client => {
      // Все синхронизации одного владельца идут строго по очереди: курсор seq не может «перескочить»
      // незавершённую запись, а проверка ревизий не гоняется с параллельным устройством.
      await client.query('select pg_advisory_xact_lock(hashtextextended($1, 0))', [user.id])
      const applied: {kind: string; id: string; rev: number}[] = []
      const conflicts: {kind: string; id: string; rev: number; data: unknown}[] = []
      for (const change of push) {
        const {rows: [current]} = await client.query(
          'select rev, data, last_mid from app.records where owner_id = $1 and kind = $2 and id = $3',
          [user.id, change.kind, change.id])
        if (current?.last_mid === change.mid) {          // повтор уже применённой операции
          applied.push({kind: change.kind, id: change.id, rev: Number(current.rev)})
        } else if (Number(current?.rev ?? 0) !== change.base) {
          conflicts.push({kind: change.kind, id: change.id, rev: Number(current?.rev ?? 0), data: current?.data ?? null})
        } else {
          const {rows: [saved]} = await client.query(
            `insert into app.records (owner_id, kind, id, rev, data, last_mid)
             values ($1, $2, $3, 1, $4, $5)
             on conflict (owner_id, kind, id) do update
               set rev = app.records.rev + 1, data = excluded.data, last_mid = excluded.last_mid,
                   seq = nextval('app.change_seq'), updated_at = now()
             returning rev`,
            [user.id, change.kind, change.id, change.data === null ? null : JSON.stringify(change.data), change.mid])
          applied.push({kind: change.kind, id: change.id, rev: Number(saved.rev)})
        }
      }
      const {rows} = await client.query(
        `select kind, id, rev, data, seq from app.records where owner_id = $1 and seq > $2 order by seq limit $3`,
        [user.id, since, PAGE + 1])
      const more = rows.length > PAGE
      const changes = rows.slice(0, PAGE).map(row => ({kind: row.kind, id: row.id, rev: Number(row.rev), data: row.data, seq: Number(row.seq)}))
      return {applied, conflicts, rejected, changes, more, cursor: changes.length ? changes[changes.length - 1].seq : since}
    })
  })

  // ── Фото ────────────────────────────────────────────────────────────────────────────────
  const mediaPath = (owner: string, id: string) => join(config.mediaDir, owner, id)

  app.put('/api/media/:id', {preHandler: authed, bodyLimit: 8 * 1024 * 1024, config: {rateLimit: {max: 40, timeWindow: 60_000}}}, async (request, reply) => {
    const {id} = request.params as {id: string}
    const body = request.body
    const owner = request.user!.id
    if (!isUuid(id) || !Buffer.isBuffer(body) || !body.length) return reply.code(400).send({error: 'Некорректный файл.'})
    const mime = sniff(body)
    if (!mime) return reply.code(415).send({error: 'Поддерживаются только JPEG, PNG и WebP.'})
    const sha = createHash('sha256').update(body).digest('hex')
    const stored = await asOwner(owner, async client => {
      const {rows: [usage]} = await client.query('select coalesce(sum(bytes), 0)::bigint as total from app.media where owner_id = $1', [owner])
      if (Number(usage.total) + body.length > config.mediaQuotaBytes) return false
      await client.query(
        `insert into app.media (owner_id, id, mime, bytes, sha256) values ($1, $2, $3, $4, $5)
         on conflict (owner_id, id) do nothing`, [owner, id, mime, body.length, sha])
      await mkdir(join(config.mediaDir, owner), {recursive: true, mode: 0o700})
      const temp = mediaPath(owner, id) + '.' + randomUUID() + '.tmp'
      await writeFile(temp, body, {mode: 0o600})
      await rename(temp, mediaPath(owner, id))
      return true
    })
    if (!stored) return reply.code(507).send({error: 'Закончилось место для фото.'})
    return {id, bytes: body.length}
  })

  app.get('/api/media/:id', {preHandler: authed}, async (request, reply) => {
    const {id} = request.params as {id: string}
    const owner = request.user!.id
    if (!isUuid(id)) return reply.code(404).send({error: 'Не найдено.'})
    const row = await asOwner(owner, async client =>
      (await client.query('select mime, bytes from app.media where owner_id = $1 and id = $2', [owner, id])).rows[0])
    const exists = row && await stat(mediaPath(owner, id)).then(() => true, () => false)
    if (!exists) return reply.code(404).send({error: 'Не найдено.'})
    return reply
      .header('Content-Type', row.mime).header('Content-Length', row.bytes)
      .header('Cache-Control', 'private, max-age=31536000, immutable')
      .header('Cross-Origin-Resource-Policy', 'same-origin')
      .header('Content-Disposition', 'inline')
      .send(createReadStream(mediaPath(owner, id)))
  })

  app.delete('/api/media/:id', {preHandler: authed}, async (request, reply) => {
    const {id} = request.params as {id: string}
    const owner = request.user!.id
    if (!isUuid(id)) return reply.code(404).send({error: 'Не найдено.'})
    await asOwner(owner, client => client.query('delete from app.media where owner_id = $1 and id = $2', [owner, id]))
    await rm(mediaPath(owner, id), {force: true})
    return {}
  })

  // ── Экспорт и удаление аккаунта ─────────────────────────────────────────────────────────
  app.post('/api/account/delete', {preHandler: authed, ...strict}, async (request, reply) => {
    const body = request.body as {account?: unknown; confirm?: unknown} | null
    const user = request.user!
    if (body?.account !== user.id || body.confirm !== user.email) return reply.code(400).send({error: 'Подтверди удаление адресом почты.'})
    await asOwner(user.id, async client => {
      await client.query('delete from app.media where owner_id = $1', [user.id])
      // Строки записей удаляет каскад от auth.users; у gymapi нет права delete на app.records.
    })
    await db.query('select auth.delete_user($1)', [user.id])
    await rm(join(config.mediaDir, user.id), {recursive: true, force: true})
    reply.clearCookie(COOKIE, cookieOptions)
    return {}
  })

  const sweep = setInterval(() => {
    void db.query('delete from auth.sessions where expires <= now()').catch(() => {})
  }, 3_600_000)
  sweep.unref()
  app.addHook('onClose', async () => { clearInterval(sweep); push.close(); await db.end() })
  await db.query('select 1')
  return app
}
