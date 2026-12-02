// Service Worker: cache R2 gallery images for instant scroll-back on mobile
const CACHE = 'orbit-dust-v4';
const MAX_ENTRIES = 180;
const DIRECT_IMAGE_HOSTS = new Set([
  'media.orbitdust.art',
  'pub-0d81359dcf6343cba33754dd0dad97fc.r2.dev',
]);
const RESIZE_HOSTS = new Set([
  'orbitdust.art',
]);

self.addEventListener('install', () => self.skipWaiting());

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

function isCacheableImage(request) {
  if (request.method !== 'GET') return false;
  let parsed;
  try {
    parsed = new URL(request.url);
  } catch {
    return false;
  }
  if (!parsed.pathname.endsWith('.webp')) return false;
  if (DIRECT_IMAGE_HOSTS.has(parsed.hostname)) return true;
  if (
    (RESIZE_HOSTS.has(parsed.hostname) || parsed.origin === self.location.origin) &&
    parsed.pathname.startsWith('/cdn-cgi/image/')
  ) {
    return true;
  }
  return false;
}

async function trimCache(cache) {
  const keys = await cache.keys();
  if (keys.length <= MAX_ENTRIES) return;
  const excess = keys.length - MAX_ENTRIES;
  await Promise.all(keys.slice(0, excess).map((k) => cache.delete(k)));
}

self.addEventListener('fetch', (event) => {
  if (!isCacheableImage(event.request)) return;

  event.respondWith(
    caches.open(CACHE).then(async (cache) => {
      const cached = await cache.match(event.request);
      if (cached) return cached;

      const response = await fetch(event.request);
      if (response.ok || response.type === 'opaque') {
        await cache.put(event.request, response.clone());
        trimCache(cache).catch(() => {});
      }
      return response;
    }).catch(() => fetch(event.request))
  );
});
