// Нагрузочная проверка стенда: вход тестовым пользователем, запись N тренировок, полная выгрузка ленты.
// Запуск на сервере: node stage-load.mjs [N=2000]
const base = 'http://127.0.0.1:18444', N = Number(process.argv[2]) || 2000
let cookie = ''
const call = async (route, body = {}) => {
  const started = performance.now()
  const response = await fetch(base + '/api/' + route, {method: 'POST', headers: {'content-type': 'application/json', 'x-gym': '1', origin: base, cookie}, body: JSON.stringify(body)})
  const set = response.headers.getSetCookie?.() || []
  if (set.length) cookie = [...cookie.split('; ').filter(Boolean).filter(c => !set.some(s => s.startsWith(c.split('=')[0] + '='))), ...set.map(s => s.split(';')[0])].join('; ')
  const json = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(route + ' ' + response.status + ' ' + JSON.stringify(json))
  return {json, ms: performance.now() - started}
}
const stats = list => { const s = [...list].sort((a, b) => a - b); return `p50 ${s[Math.floor(s.length / 2)].toFixed(1)} мс, p95 ${s[Math.floor(s.length * 0.95)].toFixed(1)} мс, макс ${s.at(-1).toFixed(1)} мс` }

const {json: config} = await call('config')
const email = `load-${Date.now()}@example.com`
const {json: login} = await call('google', {credential: JSON.stringify({sub: 'load-' + Date.now(), email, nonce: config.nonce})})
const account = login.user.id
const workout = i => ({date: new Date(Date.UTC(2020, 0, 1) + i * 864e5).toISOString().slice(0, 10), name: 'Тренировка ' + i, finished: true, items: Array.from({length: 6}, (_, e) => ({id: 'e' + e, exerciseId: 'ex' + e, name: 'Упражнение ' + e, reps: '8–12', sets: Array.from({length: 4}, () => ({done: true, weight: 60 + e * 5, reps: 10, rir: 2}))}))})
const push = []
for (let i = 0; i < N; i += 100) {
  const batch = Array.from({length: Math.min(100, N - i)}, (_, k) => ({mid: crypto.randomUUID(), kind: 'workout', id: 'w' + (i + k), base: 0, data: workout(i + k)}))
  const {json, ms} = await call('sync', {account, since: 1e12, push: batch})
  if (json.applied.length !== batch.length) throw new Error('применено не всё: ' + JSON.stringify(json).slice(0, 300))
  push.push(ms)
}
console.log(`запись ${N} тренировок пачками по 100: ${stats(push)}`)
const single = []
for (let i = 0; i < 50; i++) { const {ms} = await call('sync', {account, since: 1e12, push: [{mid: crypto.randomUUID(), kind: 'workout', id: 'w0', base: i + 1, data: workout(i)}]}); single.push(ms) }
console.log(`запись одного подхода (одна запись): ${stats(single)}`)
let since = 0, pages = 0, total = 0; const pull = []
for (;;) { const {json, ms} = await call('sync', {account, since, push: []}); pull.push(ms); pages++; total += json.changes.length; since = json.cursor; if (!json.more) break }
console.log(`полная выгрузка на новое устройство: ${total} записей за ${pages} запросов, всего ${pull.reduce((a, b) => a + b, 0).toFixed(0)} мс (${stats(pull)})`)
const idle = []
for (let i = 0; i < 100; i++) { const {ms} = await call('sync', {account, since, push: []}); idle.push(ms) }
console.log(`пустая сверка: ${stats(idle)}`)
await call('account/delete', {account, confirm: email})
console.log('тестовый аккаунт удалён')
