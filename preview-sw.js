const ROOT = new URL('./', self.location.href);
const IN_NEXT = ROOT.pathname.endsWith('/next/');
const DIARY = IN_NEXT ? ROOT : new URL('next/', ROOT);
const PREFIX = 'gym-required-react-' + (IN_NEXT ? 'next-' : 'root-');
const CACHE = PREFIX + "v29.0.0-postgres-1";
const INDEX = new URL('index.html', ROOT);
const MEDIA = new URL('../exercise-media/', DIARY);
const MANIFEST = new URL('manifest.webmanifest', ROOT);

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    const url = new URL('assets/precache.json', DIARY);
    const response = await fetch(url, {cache: 'reload'});
    if (!response.ok) throw new Error('Precache manifest unavailable');
    const files = await response.json();
    await cache.addAll([ROOT.href, ...files.map(path => new URL(path, DIARY).href)]
      .map(path => new Request(path, {cache: 'reload'})));
    if (!IN_NEXT) await Promise.allSettled([cache.add(MANIFEST), cache.add(new URL('icon.svg', ROOT))]);
    try {
      const photos = await fetch(new URL('catalog.json', MEDIA), {cache: 'reload'});
      if (photos.ok) {
        const catalog = await photos.json();
        await cache.addAll(catalog.files.map(path => new URL(path, MEDIA).href));
      }
    } catch {
      // The diary can still be installed when optional exercise imagery is unavailable.
    }
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    for (const name of await caches.keys()) {
      const retired = name.startsWith('gym-react-shell-') || (!IN_NEXT && name.startsWith('gym-shell-'));
      if (retired || (name.startsWith(PREFIX) && name !== CACHE)) {
        await caches.delete(name);
      }
    }
    await self.clients.claim();
  })());
});

async function respond(request, shell) {
  const cache = await caches.open(CACHE);
  const cacheKey = shell ? ROOT.href : request;
  const cached = await cache.match(cacheKey);
  if (!shell && cached) return cached;
  const controller = new AbortController();
  const deadline = setTimeout(() => controller.abort(), 3000);
  try {
    const response = await fetch(request, {signal: controller.signal});
    if (!response.ok) return cached ?? response;
    try { await cache.put(cacheKey, response.clone()); } catch {
      if (controller.signal.aborted) return cached ?? Response.error();
    }
    return response;
  } catch {
    return cached ?? Response.error();
  } finally {
    clearTimeout(deadline);
  }
}

self.addEventListener('fetch', event => {
  const url = new URL(event.request.url);
  if (url.origin !== ROOT.origin || event.request.method !== 'GET') return;
  const shell = event.request.mode === 'navigate' && [ROOT.pathname, INDEX.pathname].includes(url.pathname);
  if (shell && (url.searchParams.has('code') || url.searchParams.has('error') || url.searchParams.has('error_code'))) return;
  const asset = ['assets/', 'models/'].some(path => url.pathname.startsWith(new URL(path, DIARY).pathname))
    || url.pathname.startsWith(MEDIA.pathname) || url.pathname === MANIFEST.pathname;
  if (shell || (asset && event.request.mode !== 'navigate')) event.respondWith(respond(event.request, shell));
});
