const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8');
const origin = 'https://hatupotezi.example';

function createServiceWorker(fetchImpl = async () => {
  throw new Error('offline');
}, initialCacheNames = []) {
  const listeners = {};
  const cacheNames = new Set(initialCacheNames);
  const entries = new Map();
  const cache = {
    addAll: async paths => paths.forEach(item => {
      entries.set(new URL(item, `${origin}/`).href, { asset: item });
    }),
    match: async request => entries.get(resolveRequest(request)),
    put: async (request, response) => entries.set(resolveRequest(request), response)
  };
  const caches = {
    open: async name => {
      cacheNames.add(name);
      return cache;
    },
    keys: async () => [...cacheNames],
    delete: async name => cacheNames.delete(name),
    match: request => cache.match(request)
  };
  const self = {
    location: new URL(`${origin}/sw.js`),
    clients: { claim: async () => {} },
    addEventListener: (name, handler) => { listeners[name] = handler; },
    skipWaiting: async () => {}
  };

  function resolveRequest(request) {
    return new URL(typeof request === 'string' ? request : request.url, `${origin}/`).href;
  }

  vm.runInNewContext(source, {
    self,
    caches,
    fetch: fetchImpl,
    URL,
    console: { error: () => {} }
  });

  return { cacheNames, entries, listeners };
}

test('pre-caches the app shell and only removes older Hatupotezi caches', async () => {
  const { cacheNames, entries, listeners } = createServiceWorker(undefined, ['hatupotezi-v3-8', 'another-app']);
  let installPromise;
  listeners.install({ waitUntil: promise => { installPromise = promise; } });
  await installPromise;

  assert.ok(entries.has(`${origin}/index.html`));

  let activatePromise;
  listeners.activate({ waitUntil: promise => { activatePromise = promise; } });
  await activatePromise;

  assert.deepEqual([...cacheNames].sort(), ['another-app', 'hatupotezi-v3-11']);
});

test('offline navigation uses the app shell, but missing assets do not receive HTML', async () => {
  const { listeners } = createServiceWorker();
  let installPromise;
  listeners.install({ waitUntil: promise => { installPromise = promise; } });
  await installPromise;

  let navigationResponse;
  listeners.fetch({
    request: { method: 'GET', url: `${origin}/reports/`, mode: 'navigate' },
    respondWith: promise => { navigationResponse = promise; }
  });
  assert.deepEqual(await navigationResponse, { asset: 'index.html' });

  let assetResponse;
  listeners.fetch({
    request: { method: 'GET', url: `${origin}/missing.js`, mode: 'same-origin' },
    respondWith: promise => { assetResponse = promise; }
  });
  await assert.rejects(assetResponse, /offline/);
});

test('caches successful responses but does not cache error responses', async () => {
  const successResponse = { ok: true, clone: () => ({ cached: true }) };
  const errorResponse = { ok: false };
  const { entries, listeners } = createServiceWorker(async request => (
    request.url.endsWith('/missing.js') ? errorResponse : successResponse
  ));

  let responsePromise;
  listeners.fetch({
    request: { method: 'GET', url: `${origin}/styles.css`, mode: 'same-origin' },
    respondWith: promise => { responsePromise = promise; }
  });
  assert.equal(await responsePromise, successResponse);
  assert.deepEqual(entries.get(`${origin}/styles.css`), { cached: true });

  listeners.fetch({
    request: { method: 'GET', url: `${origin}/missing.js`, mode: 'same-origin' },
    respondWith: promise => { responsePromise = promise; }
  });
  assert.equal(await responsePromise, errorResponse);
  assert.equal(entries.has(`${origin}/missing.js`), false);
});
