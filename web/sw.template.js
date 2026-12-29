// Service worker Gym. Собирается из sw.template.js: сборка подставляет версию и список файлов оболочки.
// Правила:
//  - /api/* никогда не кешируется и не перехватывается;
//  - оболочка (index.html + js/css/шрифты) кешируется целиком под версией и отдаётся из кеша —
//    приложение открывается без сети, а страница и скрипты всегда одной версии;
//  - новая версия ждёт, пока пользователь нажмёт «Обновить» (тренировка не прерывается перезагрузкой);
//  - кеши прежних версий удаляются только после активации новой.
const VERSION = '__SW_VERSION__'
const SHELL = 'gym4-shell-' + VERSION
const MEDIA = 'gym4-media-1'
const FILES = __SW_FILES__

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(SHELL)
    await cache.addAll(FILES.map(url => new Request(url, {cache: 'reload'})))
    // Переход с прежнего поколения приложения (кеши gym-required-*): старая страница не умеет
    // показывать кнопку обновления, поэтому активируемся сразу.
    const names = await caches.keys()
    if (!names.some(name => name.startsWith('gym4-shell-') && name !== SHELL)) await self.skipWaiting()
  })())
})

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const names = await caches.keys()
    const legacy = names.some(name => name.startsWith('gym-required-'))
    await Promise.all(names.filter(name => name !== SHELL && name !== MEDIA && (name.startsWith('gym4-') || name.startsWith('gym-required-'))).map(name => caches.delete(name)))
    await self.clients.claim()
    if (legacy) for (const client of await self.clients.matchAll({type: 'window'})) client.navigate(client.url).catch(() => {})
  })())
})

// Уведомление об окончании отдыха. iPhone требует показать уведомление на каждое полученное сообщение.
self.addEventListener('push', event => {
  let data = {}
  try { data = event.data ? event.data.json() : {} } catch { /* пустое сообщение */ }
  event.waitUntil(self.registration.showNotification(data.title || 'Отдых закончился', {
    body: data.body || 'Пора к следующему подходу', tag: data.tag || 'rest', renotify: true, icon: '/icon-192.png', badge: '/icon-192.png',
  }))
})
self.addEventListener('notificationclick', event => {
  event.notification.close()
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({type: 'window', includeUncontrolled: true})
    if (windows.length) return windows[0].focus()
    return self.clients.openWindow('/')
  })())
})

self.addEventListener('message', event => {
  if (event.data === 'update') void self.skipWaiting()
})

const cacheFirst = async (request, cacheName) => {
  const cache = await caches.open(cacheName)
  const hit = await cache.match(request, {ignoreVary: true})
  if (hit) return hit
  const response = await fetch(request)
  if (response.ok && response.status === 200) void cache.put(request, response.clone()).catch(() => {})
  return response
}

self.addEventListener('fetch', event => {
  const request = event.request
  if (request.method !== 'GET') return
  const url = new URL(request.url)
  if (url.origin !== self.location.origin || url.pathname.startsWith('/api/') || url.pathname === '/sw.js') return
  if (request.mode === 'navigate') {
    event.respondWith(caches.match('/', {cacheName: SHELL, ignoreVary: true}).then(hit => hit || fetch(request)))
    return
  }
  if (url.pathname.startsWith('/exercise-media/') || url.pathname.startsWith('/models/')) {
    event.respondWith(cacheFirst(request, MEDIA).catch(() => new Response('', {status: 504})))
    return
  }
  event.respondWith(caches.match(request, {cacheName: SHELL, ignoreVary: true}).then(hit => hit || (url.pathname.startsWith('/assets/') ? cacheFirst(request, SHELL) : fetch(request))))
})
