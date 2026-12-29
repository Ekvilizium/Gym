// Интеграционные тесты API на настоящем PostgreSQL (см. test/run.sh — временный кластер).
import {after, before, test} from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {mkdtempSync, rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import pg from 'pg'
import {buildApp, sniff} from '../src/app.ts'
import {config} from '../src/config.ts'
import {migrate} from '../src/migrate.ts'

const mediaDir = mkdtempSync(join(tmpdir(), 'gym-media-'))
const settings = {...config, testVerifier: true, googleClientId: '', mediaDir, mediaQuotaBytes: 3000, vapidPublic: 'test-public', vapidPrivate: 'test-private'}
const pushed: {endpoint: string; payload: {title: string; body: string; tag: string}}[] = []
let app: Awaited<ReturnType<typeof buildApp>>
const admin = new pg.Client({host: config.dbSocket, database: config.dbName})

before(async () => {
  await migrate({log: () => {}})
  await admin.connect()
  app = await buildApp(settings, {pushSend: async (sub, payload) => { pushed.push({endpoint: sub.endpoint, payload: JSON.parse(payload)}) }})
})
after(async () => { await app.close(); await admin.end(); rmSync(mediaDir, {recursive: true, force: true}) })

const base = {'x-gym': '1', 'content-type': 'application/json', host: 'gym.test'}
type Jar = {cookie: string; id: string}
const cookies = (response: {cookies: {name: string; value: string}[]}) => response.cookies.map(c => `${c.name}=${c.value}`).join('; ')
async function call(path: string, body: unknown = {}, jar?: Jar, extra: Record<string, string> = {}) {
  const response = await app.inject({method: 'POST', url: '/api/' + path, headers: {...base, ...(jar ? {cookie: jar.cookie} : {}), ...extra}, payload: JSON.stringify(body)})
  return {status: response.statusCode, body: response.json(), raw: response}
}
async function signIn(sub: string, email = sub + '@example.com'): Promise<Jar> {
  const start = await call('config')
  const challenge = cookies(start.raw)
  const done = await app.inject({method: 'POST', url: '/api/google', headers: {...base, cookie: challenge},
    payload: JSON.stringify({credential: JSON.stringify({sub, email, nonce: start.body.nonce})})})
  assert.equal(done.statusCode, 200)
  return {cookie: cookies(done), id: done.json().user.id}
}
const workout = (date: string, weight = 80) => ({date, name: 'Верх', finished: true, startedAt: 1, endedAt: 2,
  items: [{id: 'i1', name: 'Жим штанги лёжа', exerciseId: 'bench', sets: [{done: true, weight, reps: 8}]}]})
const push = (jar: Jar, since: number, changes: unknown[]) => call('sync', {account: jar.id, since, push: changes}, jar)

test('CSRF: без заголовка X-Gym и с чужим Origin запрос отклоняется', async () => {
  const noHeader = await app.inject({method: 'POST', url: '/api/me', headers: {'content-type': 'application/json', host: 'gym.test'}, payload: '{}'})
  assert.equal(noHeader.statusCode, 403)
  assert.equal((await call('me', {}, undefined, {origin: 'https://evil.example'})).status, 403)
  assert.equal((await call('me', {}, undefined, {origin: 'https://gym.test'})).status, 200)
})

test('вход: неверный nonce и отсутствие челленджа отклоняются', async () => {
  const start = await call('config')
  const bad = await app.inject({method: 'POST', url: '/api/google', headers: {...base, cookie: cookies(start.raw)},
    payload: JSON.stringify({credential: JSON.stringify({sub: 'x', email: 'x@example.com', nonce: 'wrong'})})})
  assert.equal(bad.statusCode, 401)
  assert.equal((await call('google', {credential: '{}'})).status, 401)
})

test('вход переадресацией: токен от Google откладывается и становится сессией только после сверки nonce', async () => {
  const form = (fields: Record<string, string>, headers: Record<string, string> = {}) => app.inject({method: 'POST', url: '/api/google/redirect',
    headers: {host: 'gym.test', 'content-type': 'application/x-www-form-urlencoded', origin: 'https://accounts.google.com', ...headers}, payload: new URLSearchParams(fields).toString()})
  const start = await call('config')
  const credential = JSON.stringify({sub: 'redirected', email: 'r@example.com', nonce: start.body.nonce})
  // Возврат от Google: без заголовка X-Gym и с чужим Origin — это единственный такой маршрут.
  const back = await form({credential, g_csrf_token: 't1'}, {cookie: 'g_csrf_token=t1'})
  assert.equal(back.statusCode, 303)
  assert.equal(back.headers.location, '/?signin=1')
  const pending = back.cookies.find(c => c.name === '__Host-gym-pending')!
  assert.ok(pending.httpOnly && pending.secure && pending.sameSite === 'Lax' && pending.maxAge === 120)
  assert.ok(!back.cookies.some(c => c.name === '__Host-gym'), 'сессия на этом шаге не создаётся')
  // Приложение подтверждает вход без токена в теле: он берётся из отложенной cookie и сверяется с nonce вкладки.
  const jar = cookies(start.raw) + '; ' + cookies(back)
  const done = await app.inject({method: 'POST', url: '/api/google', headers: {...base, cookie: jar}, payload: '{}'})
  assert.equal(done.statusCode, 200)
  assert.equal(done.json().user.email, 'r@example.com')
  assert.ok(done.cookies.some(c => c.name === '__Host-gym' && c.value))
  assert.ok(done.cookies.some(c => c.name === '__Host-gym-pending' && !c.value), 'отложенный токен одноразовый')

  // Подброшенный токен (nonce чужой вкладки) сессией не становится.
  const victim = await call('config')
  const planted = await form({credential: JSON.stringify({sub: 'attacker', email: 'a@example.com', nonce: 'attacker-nonce'})})
  const refused = await app.inject({method: 'POST', url: '/api/google', headers: {...base, cookie: cookies(victim.raw) + '; ' + cookies(planted)}, payload: '{}'})
  assert.equal(refused.statusCode, 401)
  // Несовпадение g_csrf_token, пустой токен и посторонний источник отклоняются.
  assert.equal((await form({credential, g_csrf_token: 'a'}, {cookie: 'g_csrf_token=b'})).headers.location, '/?signin=failed')
  assert.equal((await form({})).headers.location, '/?signin=failed')
  assert.equal((await form({credential}, {origin: 'https://evil.example'})).statusCode, 403)
  // Остальные маршруты по-прежнему закрыты для чужих страниц.
  assert.equal((await app.inject({method: 'POST', url: '/api/google', headers: {host: 'gym.test', 'content-type': 'application/x-www-form-urlencoded', origin: 'https://accounts.google.com'}, payload: 'credential=x'})).statusCode, 403)
})

test('сессия: cookie защищена, идентификатор пользователя стабилен между входами', async () => {
  const start = await call('config')
  const done = await app.inject({method: 'POST', url: '/api/google', headers: {...base, cookie: cookies(start.raw)},
    payload: JSON.stringify({credential: JSON.stringify({sub: 'stable', email: 's@example.com', nonce: start.body.nonce})})})
  const session = done.cookies.find(c => c.name === '__Host-gym')!
  assert.ok(session.httpOnly && session.secure && session.sameSite === 'Lax' && session.path === '/')
  const again = await signIn('stable', 's@example.com')
  assert.equal(again.id, done.json().user.id)
  const stored = await admin.query('select token from auth.sessions where owner = $1', [again.id])
  assert.ok(stored.rows.every(r => !again.cookie.includes(r.token)), 'в базе хранится только хеш токена')
})

test('без входа синхронизация и медиа недоступны', async () => {
  assert.equal((await call('sync', {account: randomUUID(), since: 0, push: []})).status, 401)
  assert.equal((await app.inject({method: 'GET', url: '/api/media/' + randomUUID(), headers: {host: 'gym.test'}})).statusCode, 401)
})

test('синхронизация: запись, чтение по курсору, идемпотентный повтор', async () => {
  const a = await signIn('sync-a')
  const mid = randomUUID()
  const change = {mid, kind: 'workout', id: 'w1', base: 0, data: workout('2026-12-01')}
  const first = await push(a, 0, [change])
  assert.deepEqual(first.body.applied, [{kind: 'workout', id: 'w1', rev: 1}])
  assert.equal(first.body.changes.length, 1)
  const replay = await push(a, first.body.cursor, [change])      // тот же mid после потери ответа
  assert.deepEqual(replay.body.applied, [{kind: 'workout', id: 'w1', rev: 1}])
  assert.equal(replay.body.changes.length, 0, 'повтор не создаёт новой версии')
  const next = await push(a, first.body.cursor, [{mid: randomUUID(), kind: 'workout', id: 'w1', base: 1, data: workout('2026-12-01', 85)}])
  assert.equal(next.body.applied[0].rev, 2)
  assert.equal(next.body.changes[0].data.items[0].sets[0].weight, 85)
})

test('конфликт: устаревшая ревизия не перезаписывает чужое изменение и возвращает версию сервера', async () => {
  const a = await signIn('conflict')
  await push(a, 0, [{mid: randomUUID(), kind: 'plan', id: 'p', base: 0, data: {name: 'A', days: []}}])
  await push(a, 0, [{mid: randomUUID(), kind: 'plan', id: 'p', base: 1, data: {name: 'Телефон', days: []}}])
  const stale = await push(a, 0, [{mid: randomUUID(), kind: 'plan', id: 'p', base: 1, data: {name: 'Ноутбук', days: []}}])
  assert.equal(stale.body.applied.length, 0)
  assert.deepEqual(stale.body.conflicts, [{kind: 'plan', id: 'p', rev: 2, data: {name: 'Телефон', days: []}}])
})

test('удаление — надгробие, которое доходит до второго устройства', async () => {
  const a = await signIn('tomb')
  const created = await push(a, 0, [{mid: randomUUID(), kind: 'body', id: '2026-12-01', base: 0, data: {date: '2026-12-01', weight: 80}}])
  const removed = await push(a, created.body.cursor, [{mid: randomUUID(), kind: 'body', id: '2026-12-01', base: 1, data: null}])
  assert.equal(removed.body.changes[0].data, null)
  assert.equal((await push(a, 0, [])).body.changes[0].data, null)
})

test('изоляция: пользователь не видит и не меняет чужие записи', async () => {
  const a = await signIn('iso-a'), b = await signIn('iso-b')
  await push(a, 0, [{mid: randomUUID(), kind: 'workout', id: 'secret', base: 0, data: workout('2026-12-02')}])
  assert.equal((await push(b, 0, [])).body.changes.length, 0)
  // Чужой account в теле при своей cookie — отказ, а не запись.
  assert.equal((await call('sync', {account: a.id, since: 0, push: []}, b)).status, 401)
  // Та же пара kind/id у другого пользователя — отдельная запись, не конфликт.
  const own = await push(b, 0, [{mid: randomUUID(), kind: 'workout', id: 'secret', base: 0, data: workout('2026-12-03')}])
  assert.equal(own.body.applied[0].rev, 1)
  assert.equal((await push(a, 0, [])).body.changes[0].data.date, '2026-12-02')
})

test('изоляция на уровне БД: роль gymapi без владельца не видит ничего, с чужим — не может писать', async () => {
  const a = await signIn('rls-a'), b = await signIn('rls-b')
  await push(a, 0, [{mid: randomUUID(), kind: 'pref', id: 'x', base: 0, data: {v: 1}}])
  const api = new pg.Client({host: config.dbSocket, database: config.dbName, user: 'gymapi'})
  await api.connect()
  try {
    assert.equal((await api.query('select count(*)::int n from app.records')).rows[0].n, 0)
    await api.query('begin'); await api.query("select set_config('gym.owner', $1, true)", [b.id])
    assert.equal((await api.query('select count(*)::int n from app.records')).rows[0].n, 0)
    await assert.rejects(api.query(`insert into app.records (owner_id, kind, id, rev, data, last_mid) values ($1, 'pref', 'y', 1, '{}', gen_random_uuid())`, [a.id]), /row-level security/)
    await api.query('rollback')
    await assert.rejects(api.query('delete from app.records'), /permission denied/)
    await assert.rejects(api.query('select google_sub from public.gym_account_records'), /permission denied|does not exist/)
  } finally { await api.end() }
})

test('валидация: мусор отклоняется поштучно, корректные записи той же пачки применяются', async () => {
  const a = await signIn('valid')
  const result = await push(a, 0, [
    {mid: randomUUID(), kind: 'workout', id: 'ok', base: 0, data: workout('2026-12-04')},
    {mid: randomUUID(), kind: 'workout', id: 'bad-date', base: 0, data: {...workout('2026-12-04'), date: 'вчера'}},
    {mid: randomUUID(), kind: 'virus', id: 'k', base: 0, data: {}},
    {mid: 'not-a-uuid', kind: 'pref', id: 'k', base: 0, data: {}},
    {mid: randomUUID(), kind: 'pref', id: '../../etc', base: 0, data: {}},
    {mid: randomUUID(), kind: 'pref', id: 'big', base: 0, data: {blob: 'x'.repeat(400_000)}},
  ])
  assert.deepEqual(result.body.applied.map((x: {id: string}) => x.id), ['ok'])
  assert.equal(result.body.rejected.length, 5)
  assert.equal((await call('sync', {account: a.id, since: 0, push: Array(201).fill({})}, a)).status, 413)
})

test('постраничная выдача изменений', async () => {
  const a = await signIn('paging')
  for (let page = 0; page < 3; page++)
    await push(a, 0, Array.from({length: 200}, (_, i) => ({mid: randomUUID(), kind: 'day', id: `d${page}-${i}`, base: 0, data: {date: '2026-01-01'}})))
  const first = await push(a, 0, [])
  assert.equal(first.body.changes.length, 500); assert.equal(first.body.more, true)
  const rest = await push(a, first.body.cursor, [])
  assert.equal(rest.body.changes.length, 100); assert.equal(rest.body.more, false)
})

test('фото: загрузка, приватность, проверка сигнатуры, квота, удаление', async () => {
  const a = await signIn('media-a'), b = await signIn('media-b')
  const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(1000, 7)])
  const id = randomUUID()
  const put = (jar: Jar, mediaId: string, body: Buffer, type = 'image/jpeg') =>
    app.inject({method: 'PUT', url: '/api/media/' + mediaId, headers: {'x-gym': '1', 'content-type': type, host: 'gym.test', cookie: jar.cookie}, payload: body})
  const get = (jar: Jar | null, mediaId: string) =>
    app.inject({method: 'GET', url: '/api/media/' + mediaId, headers: {host: 'gym.test', ...(jar ? {cookie: jar.cookie} : {})}})
  assert.equal((await put(a, id, jpeg)).statusCode, 200)
  const mine = await get(a, id)
  assert.equal(mine.statusCode, 200); assert.equal(mine.headers['content-type'], 'image/jpeg')
  assert.match(String(mine.headers['cache-control']), /private/)
  assert.equal(mine.rawPayload.length, jpeg.length)
  assert.equal((await get(b, id)).statusCode, 404, 'чужое фото недоступно')
  assert.equal((await get(null, id)).statusCode, 401)
  assert.equal((await put(a, randomUUID(), Buffer.from('<html><script>alert(1)</script>'))).statusCode, 415, 'HTML под видом JPEG')
  assert.equal((await put(a, '../' + id, jpeg)).statusCode >= 400, true)
  assert.equal((await put(a, randomUUID(), Buffer.concat([jpeg, jpeg, jpeg]))).statusCode, 507, 'квота')
  const del = await app.inject({method: 'DELETE', url: '/api/media/' + id, headers: {'x-gym': '1', host: 'gym.test', cookie: b.cookie}})
  assert.equal(del.statusCode, 200); assert.equal((await get(a, id)).statusCode, 200, 'чужое удаление не действует')
  await app.inject({method: 'DELETE', url: '/api/media/' + id, headers: {'x-gym': '1', host: 'gym.test', cookie: a.cookie}})
  assert.equal((await get(a, id)).statusCode, 404)
  assert.equal(sniff(Buffer.from('RIFF0000WEBPVP8 ')), 'image/webp')
})

test('выход и отзыв: сессия перестаёт действовать, остальные устройства отзываются', async () => {
  const phone = await signIn('devices'), laptop = await signIn('devices')
  assert.equal((await call('sessions', {}, phone)).body.sessions.length, 2)
  assert.equal((await call('sessions/revoke', {}, phone)).body.revoked, 1)
  assert.equal((await call('me', {}, laptop)).body.user, null)
  await call('logout', {}, phone)
  assert.equal((await call('me', {}, phone)).body.user, null)
  assert.equal((await push(phone, 0, [])).status, 401)
})

test('истёкшая сессия не принимается, а близкая к истечению — продлевается', async () => {
  const a = await signIn('expiry')
  await admin.query(`update auth.sessions set expires = now() + interval '3 days' where owner = $1`, [a.id])
  assert.ok((await call('me', {}, a)).body.user)
  const {rows: [renewed]} = await admin.query(`select expires > now() + interval '29 days' as ok from auth.sessions where owner = $1`, [a.id])
  assert.equal(renewed.ok, true)
  await admin.query(`update auth.sessions set expires = now() - interval '1 second' where owner = $1`, [a.id])
  assert.equal((await call('me', {}, a)).body.user, null)
})

test('release: принимает только целое число', async () => {
  const a = await signIn('release')
  await call('release', {release: "1; drop table auth.users"}, a)
  await call('release', {release: 30}, a)
  assert.equal((await call('me', {}, a)).body.user.release, 30)
})

test('удаление аккаунта требует подтверждения и стирает все данные пользователя', async () => {
  const a = await signIn('gone', 'gone@example.com'), other = await signIn('stays')
  await push(a, 0, [{mid: randomUUID(), kind: 'pref', id: 'p', base: 0, data: {}}])
  await push(other, 0, [{mid: randomUUID(), kind: 'pref', id: 'p', base: 0, data: {}}])
  assert.equal((await call('account/delete', {account: a.id, confirm: 'нет'}, a)).status, 400)
  assert.equal((await call('account/delete', {account: a.id, confirm: 'gone@example.com'}, a)).status, 200)
  const left = await admin.query('select owner_id from app.records where owner_id = any($1)', [[a.id, other.id]])
  assert.deepEqual(left.rows.map(r => r.owner_id), [other.id])
  assert.equal((await call('me', {}, a)).body.user, null)
})

test('перенос старых документов миграцией 0002', async () => {
  const {rows} = await admin.query(`select r.kind, r.id, r.data from app.records r join auth.users u on u.id = r.owner_id where u.google_sub = 'legacy-fixture' order by r.kind`)
  assert.equal(rows.length, 2)
  assert.equal(rows[0].kind, 'pref'); assert.equal(rows[0].id, 'legacy-v3'); assert.equal(rows[0].data.rest, 90)
  assert.equal(rows[1].kind, 'workout'); assert.equal(rows[1].data.legacyKey, '2026-12-11|base|d0')
  const kept = await admin.query('select count(*)::int n from public.gym_account_records')
  assert.equal(kept.rows[0].n, 2, 'исходные строки не удалены')
})

test('представление app.sets раскладывает подходы', async () => {
  const a = await signIn('views')
  await push(a, 0, [{mid: randomUUID(), kind: 'workout', id: 'v', base: 0, data: workout('2026-12-05', 92.5)}])
  const {rows} = await admin.query('select exercise, weight, reps, done from app.sets where owner_id = $1', [a.id])
  assert.deepEqual(rows, [{exercise: 'Жим штанги лёжа', weight: '92.5', reps: '8', done: true}])
})

test('напоминание об окончании отдыха: ставится, заменяется, снимается; чужие адреса не принимаются', async () => {
  const jar = await signIn('push-user')
  const subscription = {endpoint: 'https://web.push.apple.com/QGk-test', keys: {p256dh: 'p'.repeat(87), auth: 'a'.repeat(22)}}
  const wait = (ms: number) => new Promise(done => setTimeout(done, ms))
  assert.equal((await call('push/key', {}, jar)).body.key, 'test-public')
  assert.equal((await call('push/key')).status, 401)
  assert.equal((await call('push/remind', {id: 'rest', in: 100, subscription})).status, 401)

  // Поставили и сдвинули: приходит одно уведомление — по последнему времени.
  pushed.length = 0
  assert.equal((await call('push/remind', {id: 'rest', in: 5000, subscription}, jar)).body.scheduled, true)
  assert.equal((await call('push/remind', {id: 'rest', in: 150, subscription, title: 'Отдых закончился', body: 'Жим штанги лёжа — подход 2'}, jar)).body.scheduled, true)
  await wait(400)
  assert.deepEqual(pushed, [{endpoint: subscription.endpoint, payload: {title: 'Отдых закончился', body: 'Жим штанги лёжа — подход 2', tag: 'rest'}}])

  // Отдых пропущен — уведомление не приходит.
  pushed.length = 0
  await call('push/remind', {id: 'rest', in: 150, subscription}, jar)
  assert.equal((await call('push/remind', {id: 'rest', in: null}, jar)).body.cancelled, true)
  await wait(400)
  assert.equal(pushed.length, 0)

  // Сервер не ходит по произвольным адресам: только известные службы уведомлений, только https, без порта.
  for (const endpoint of ['https://evil.example/hook', 'http://web.push.apple.com/x', 'https://127.0.0.1/x', 'https://web.push.apple.com:8443/x', 'https://push.apple.com.evil.example/x'])
    assert.equal((await call('push/remind', {id: 'rest', in: 100, subscription: {...subscription, endpoint}}, jar)).status, 400, endpoint)
  // Слишком далёкое время, мусор вместо времени и некорректное имя отклоняются.
  assert.equal((await call('push/remind', {id: 'rest', in: 3 * 3600_000, subscription}, jar)).status, 400)
  assert.equal((await call('push/remind', {id: 'rest', in: 'скоро', subscription}, jar)).status, 400)
  assert.equal((await call('push/remind', {id: '../x', in: 100, subscription}, jar)).status, 400)
  // Не больше четырёх одновременных напоминаний на аккаунт.
  for (const id of ['a', 'b', 'c', 'd']) assert.equal((await call('push/remind', {id, in: 60_000, subscription}, jar)).body.scheduled, true)
  assert.equal((await call('push/remind', {id: 'e', in: 60_000, subscription}, jar)).body.scheduled, false)
  for (const id of ['a', 'b', 'c', 'd']) await call('push/remind', {id, in: null}, jar)
})
