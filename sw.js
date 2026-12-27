const CACHE_NAME = 'hatupotezi-v3-14';
const APP_ASSETS = [
  './',
  'index.html',
  'styles.css',
  'app.js',
  'features.js',
  'features2.js',
  'workspace-backup.js',
  'supabase-config.js',
  'vendor/supabase.js',
  'supabase.js',
  'logo-full.jpg',
  'logo-mark.png',
  'icon-192.png',
  'icon-512.png',
  'icon.svg',
  'manifest.webmanifest'
];

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then(cache => cache.addAll(APP_ASSETS))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(
        keys
          .filter(key => key.startsWith('hatupotezi-') && key !== CACHE_NAME)
          .map(key => caches.delete(key))
      ))
      .then(() => self.clients.claim())
  );
});

async function fetchWithOfflineFallback(request) {
  let response;
  try {
    response = await fetch(request);
  } catch (error) {
    const cache = await caches.open(CACHE_NAME);
    const cached = await cache.match(request);
    if (cached) return cached;

    if (request.mode === 'navigate') {
      const appShell = await cache.match(new URL('index.html', self.location).href);
      if (appShell) return appShell;
    }

    throw error;
  }

  if (response.ok) {
    try {
      const cache = await caches.open(CACHE_NAME);
      await cache.put(request, response.clone());
    } catch (error) {
      console.error('Could not update the Hatupotezi offline cache.', error);
    }
  }

  return response;
}

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  event.respondWith(fetchWithOfflineFallback(request));
});
