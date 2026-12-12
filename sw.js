const CACHE = 'gym-shell-v9';
const ROOT = new URL('./', self.location.href);
const INDEX = new URL('index.html', ROOT);
const MEDIA = new URL('exercise-media/', ROOT);
const ASSETS = [
  'manifest.webmanifest', 'icon.svg', 'diary-media.js', 'diary-store.js', 'diary-format.js', 'diary-dialog.js',
].map(path => new URL(path, ROOT).href);

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    const urls = [INDEX.href, ...ASSETS];
    await cache.addAll(urls.map(url => new Request(url, { cache: 'reload' })));
    try {
      const response = await fetch(new URL('catalog.json', MEDIA), {cache: 'reload'});
      if (response.ok) {
        const catalog = await response.json();
        await cache.addAll(catalog.files.map(path => new URL(path, MEDIA).href));
      }
    } catch {
      // Exercise imagery is optional for a first installation of the diary.
    }
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names.filter(name => name.startsWith('gym-shell-') && name !== CACHE).map(name => caches.delete(name)));
    await self.clients.claim();
  })());
});

async function loadDiary(request) {
  const cache = await caches.open(CACHE);
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 3000);
  try {
    const response = await fetch(request, { cache: 'no-store', signal: controller.signal });
    if (!response.ok) return (await cache.match(INDEX.href)) ?? response;
    try { await cache.put(INDEX.href, response.clone()); } catch {
      if (controller.signal.aborted) return (await cache.match(INDEX.href)) ?? Response.error();
    }
    return response;
  } catch {
    return (await cache.match(INDEX.href)) ?? Response.error();
  } finally {
    clearTimeout(timeout);
  }
}

self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  if (url.origin !== ROOT.origin) return;
  if (event.request.mode === 'navigate' && [ROOT.pathname, INDEX.pathname].includes(url.pathname)) {
    event.respondWith(loadDiary(event.request));
  } else if (ASSETS.includes(url.href) || (url.pathname.startsWith(MEDIA.pathname) && event.request.mode !== 'navigate')) {
    event.respondWith((async () => (await (await caches.open(CACHE)).match(url.href)) ?? fetch(event.request))());
  }
});
