const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
const policy = require('./src/config/public-cache.json');

async function testFirstVisit() {
  const origin = 'https://example.test';
  const entries = new Map();
  const requests = [];
  let cacheBarrier;
  let cacheDenied = false;
  let response = Response.json({ films: [{ id: 1 }], total: 1 });
  const href = input => typeof input === 'string' ? input : input.url;
  const caches = { async open(name) {
    assert.equal(name, policy.name);
    if (cacheDenied) throw new Error('Storage unavailable');
    return {
      async put(url, value) { await cacheBarrier; entries.set(href(url), value); },
      async delete(url) { return entries.delete(href(url)); },
      async keys() { return [...entries.keys()].map(url => new Request(url)); },
    };
  } };
  const navigator = { serviceWorker: { controller: null } };
  const window = { location: { origin }, caches };
  const globals = { URL, Response, FormData, caches, navigator, window, __SW_ENABLED__: true,
    fetch: async (url, options) => { requests.push({ url: url.href, ...options }); return response.clone(); },
  };
  function load(file, imports) {
    const context = vm.createContext({ ...globals, exports: {}, require: name => {
      assert(name in imports, name);
      return imports[name];
    } });
    const code = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
    }).outputText;
    vm.runInContext(code, context);
    return context.exports;
  }
  const cache = load('src/services/public-api-cache.ts', { '../config/public-cache.json': policy });
  const { request } = load('src/api/http.ts', {
    './errors.js': { HttpStatus: { NO_CONTENT: 204 } },
    '../config.js': { API_URL: origin },
    '../services/offline-storage.js': { offlineAccount: () => null },
    '../services/public-api-cache.js': cache,
  });

  let release;
  cacheBarrier = new Promise(resolve => { release = resolve; });
  let delivered = false;
  const pending = request('/films', { params: { limit: 100 } }).then(data => { delivered = true; return data; });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(delivered, false, 'first data must not precede its cache write');
  assert.equal(entries.size, 0);
  navigator.serviceWorker.controller = {}; // Activation while the first request is still pending.
  release();
  assert.equal((await pending).films[0].id, 1);
  assert(entries.has(origin + '/api/films?limit=100'));
  assert.equal(requests.length, 1, 'do not refetch data after worker activation');
  assert.equal(requests[0].credentials, 'omit', 'public snapshots must come from anonymous reads');
  cacheBarrier = undefined;

  const publicPaths = ['/genres', '/collections', '/collections/1', '/films/1', '/films/1/people',
    '/films/1/rating', '/films/1/reviews', '/people/1', '/search/films?q=a', '/search/persons?q=a'];
  navigator.serviceWorker.controller = null;
  for (const path of publicPaths) {
    await request(path);
    assert(entries.has(origin + '/api' + path), path);
  }
  const size = entries.size;
  for (const path of ['/authorised', '/me/profile', '/me/library', '/me/preferences', '/films/1/rating/me']) {
    await request(path);
    assert.equal(requests.at(-1).credentials, 'include');
  }
  await request('/films/1/rating', { method: 'PUT', body: { score: 5 } });
  await request('/films', { origin: 'https://example.test:8443' });
  assert.equal(entries.size, size, 'private, mutation and other-origin responses must not enter public storage');
  assert.equal(requests.at(-1).credentials, 'include');

  for (const control of ['no-store', 'private, max-age=60']) {
    response = Response.json({ value: 'uncacheable' }, { headers: { 'Cache-Control': control } });
    await request('/films/999');
    assert(!entries.has(origin + '/api/films/999'));
  }
  response = new Response('<html>proxy error</html>', { headers: { 'Content-Type': 'text/html' } });
  await assert.rejects(request('/films/998'), { status: 502 });
  assert(!entries.has(origin + '/api/films/998'));
  response = Response.json({ error: 'temporary failure' }, { status: 503 });
  await assert.rejects(request('/films/998'), { status: 503 });
  assert(!entries.has(origin + '/api/films/998'));
  response = Response.json({ error: 'removed' }, { status: 404 });
  await assert.rejects(request('/films/1'), { status: 404 });
  assert(!entries.has(origin + '/api/films/1'), 'remove obsolete cached records');

  response = Response.json({ online: true });
  navigator.serviceWorker.controller = {};
  await request('/films/997');
  assert(!entries.has(origin + '/api/films/997'), 'controlled pages leave caching to the worker');
  navigator.serviceWorker.controller = null;
  cacheDenied = true;
  assert.equal((await request('/films/996')).online, true, 'storage restrictions must not break online reads');
  cacheDenied = false;
  for (let i = 0; i <= policy.limit; i++) entries.set(origin + '/seed/' + i, Response.json({ id: i }));
  await request('/films/995');
  assert.equal(entries.size, policy.limit);
  assert(entries.has(origin + '/api/films/995'));
  console.log('Passed: first-visit cache, activation race, no duplicate fetch, public-only credentials, cache policy, storage failure and bounded entries.');
}

testFirstVisit().catch(error => { console.error(error); process.exitCode = 1; });
