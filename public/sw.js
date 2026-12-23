const CACHE_NAME = 'urbanpulse-shell-v1';
const INDEX_URL = '/index.html';
const LOGO_URLS = ['/brand/icon-192.png', '/brand/icon-512.png'];
const ASSET_PATH_PATTERN = /^\/assets\/[^/]+\.(?:js|css)$/;

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    const indexResponse = await fetch(INDEX_URL, { cache: 'no-store' });
    if (!indexResponse.ok || indexResponse.type !== 'basic') {
      throw new Error(`Unable to cache app shell: ${indexResponse.status}`);
    }

    const indexHtml = await indexResponse.clone().text();
    await cache.put(INDEX_URL, indexResponse);

    const assetUrls = [...indexHtml.matchAll(/(?:src|href)=["']([^"']+)["']/g)]
      .map(([, source]) => new URL(source, self.location.origin))
      .filter((url) => url.origin === self.location.origin && ASSET_PATH_PATTERN.test(url.pathname))
      .map((url) => `${url.pathname}${url.search}`);

    await Promise.all([...new Set([...assetUrls, ...LOGO_URLS])].map(async (url) => {
      const response = await fetch(url, { cache: 'no-store' });
      if (!response.ok || response.type !== 'basic') {
        throw new Error(`Unable to cache app shell asset ${url}: ${response.status}`);
      }
      await cache.put(url, response);
    }));
  })());
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const cacheNames = await caches.keys();
    await Promise.all(cacheNames
      .filter((name) => name.startsWith('urbanpulse-shell-') && name !== CACHE_NAME)
      .map((name) => caches.delete(name)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  const url = new URL(request.url);

  if (request.method !== 'GET'
    || url.origin !== self.location.origin
    || url.pathname === '/api'
    || url.pathname.startsWith('/api/')
    || url.pathname === '/uploads'
    || url.pathname.startsWith('/uploads/')) {
    return;
  }

  if (request.mode === 'navigate') {
    event.respondWith(fetch(request).catch(async () => {
      const cache = await caches.open(CACHE_NAME);
      return (await cache.match(INDEX_URL)) || Response.error();
    }));
    return;
  }

  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME);
    return (await cache.match(request)) || fetch(request);
  })());
});
