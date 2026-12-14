/* Cache only integrity-checked release assets in this WorkCraft scope. */
importScripts('./precache.js');

const scope = self.registration.scope;
const prefix = 'workcraft-shell:' + scope + ':';
const cacheName = prefix + self.WC_RELEASE;
const entry = new URL('index.html', scope).href;
const assets = new Map(self.WC_PRECACHE.map(([path, integrity]) => [new URL(path, scope).href, integrity]));

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(cacheName);
    try {
      await cache.addAll([...assets].map(([url, integrity]) =>
        new Request(url, { integrity, cache:'reload', credentials:'omit', redirect:'error' })));
    } catch (error) {
      await caches.delete(cacheName);
      throw error;
    }
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) {
      if (key.startsWith(prefix) && key !== cacheName) await caches.delete(key);
    }
    await self.clients.claim();
  })());
});

self.addEventListener('message', event => {
  if (event.data?.type !== 'WORKCRAFT_APPLY_UPDATE' || !event.source?.url.startsWith(scope)) return;
  event.waitUntil((async () => {
    const clients = await self.clients.matchAll({type:'window', includeUncontrolled:true});
    if (clients.some(client => client.id !== event.source.id && client.url.startsWith(scope))) {
      event.source.postMessage({type:'WORKCRAFT_UPDATE_OTHER_WINDOWS'});
      return;
    }
    await self.skipWaiting();
  })());
});

self.addEventListener('fetch', event => {
  const request = event.request;
  if (!['GET','HEAD'].includes(request.method) || request.headers.has('authorization') || request.headers.has('range')) return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin || !url.href.startsWith(scope)) return;
  const isEntry = request.mode === 'navigate' &&
    (url.pathname === new URL(scope).pathname || url.pathname === new URL(entry).pathname);
  const target = isEntry ? entry : url.href;
  if (!assets.has(target)) return;
  event.respondWith((async () => {
    const cache = await caches.open(cacheName);
    const cached = await cache.match(target);
    if (cached) return request.method==='HEAD' ? new Response(null,{headers:cached.headers}) : cached;
    // Verify the exact revision even if an individual cached asset was evicted.
    return fetch(target, { integrity:assets.get(target), cache:'no-store', credentials:'omit', redirect:'error', method:request.method });
  })());
});
