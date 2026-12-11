// sw.js 的快取策略：把真的 sw.js 放進 vm，用假的 caches／fetch／計時器跑。
// 重點：頁面一定全舊或全新（逾時用快取首頁的頁面，之後都用快取）；其他檔案只在網路錯誤時才用快取；所有頁面存在同一個鍵。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CODE = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
const SCOPE = 'https://x.test/app/';
const HOME = SCOPE;

const res = body => ({ ok: true, type: 'basic', body, clone() { return res(body); } });
const keyOf = r => (typeof r === 'string' ? new URL(r, SCOPE).href : r.url);

function makeSw() {
  const listeners = {};
  const stores = new Map();
  const timers = [];
  let fetchImpl = () => Promise.reject(new TypeError('offline'));
  const cacheFor = name => {
    if (!stores.has(name)) stores.set(name, new Map());
    const m = stores.get(name);
    return {
      match: async r => m.get(keyOf(r)),
      put: async (r, v) => { m.set(keyOf(r), v); },
      add: async () => {},
    };
  };
  class Request {
    constructor(u, opts = {}) { this.url = new URL(typeof u === 'string' ? u : u.url, SCOPE).href; this.cache = opts.cache; this.mode = opts.mode ?? 'cors'; this.method = 'GET'; }
  }
  const self = {
    registration: { scope: SCOPE },
    location: new URL('sw.js', SCOPE),
    addEventListener: (t, fn) => { listeners[t] = fn; },
    skipWaiting: async () => {},
    clients: { claim: async () => {} },
  };
  const ctx = vm.createContext({
    self, URL, Request, Promise, Set, Map, Array,
    caches: { open: async n => cacheFor(n), keys: async () => [...stores.keys()], delete: async n => stores.delete(n) },
    fetch: (r, o) => fetchImpl(r, o),
    setTimeout: cb => { timers.push(cb); return timers.length; },
    clearTimeout: () => {},
  });
  vm.runInContext(CODE, ctx);
  const cacheName = /const VERSION = '([^']+)'/.exec(CODE)[1];
  const cache = () => stores.get(`classroom-manager-sim-${cacheName}`) ?? new Map();
  function dispatch(url, { mode = 'cors', clientId = 'c0', resultingClientId = '' } = {}) {
    const waits = [];
    let p;
    const request = new Request(url, { mode });
    listeners.fetch({ request, clientId, resultingClientId, respondWith: x => { p = x; }, waitUntil: x => waits.push(x) });
    return { response: p, waits };
  }
  return {
    dispatch, cache, stores, listeners,
    setFetch: fn => { fetchImpl = fn; },
    fireTimers: () => { while (timers.length) timers.shift()(); },
    seed: async (url, body) => { await cacheFor(`classroom-manager-sim-${cacheName}`).put(url, res(body)); },
  };
}

const tick = () => new Promise(r => setImmediate(r));

test('cache version is bumped and the precache list is relative', () => {
  assert.match(CODE, /const VERSION = 'v3';/);
  const core = /const CORE = \[([^\]]*)\]/.exec(CODE)[1].match(/'([^']*)'/g).map(s => s.slice(1, -1));
  for (const f of core) assert.ok(!f.startsWith('/'), f);
  assert.match(CODE, /cache: 'reload'/, 'install bypasses the HTTP cache');
});

test('navigations (any query string) are stored under one home key', async () => {
  const sw = makeSw();
  sw.setFetch(async () => res('new page'));
  const { response, waits } = sw.dispatch(`${SCOPE}?seed=3&utm=x`, { mode: 'navigate' });
  assert.equal((await response).body, 'new page');
  await Promise.all(waits);
  assert.equal(sw.cache().get(HOME).body, 'new page');
  assert.equal([...sw.cache().keys()].filter(k => k.includes('?')).length, 0, 'no per-query page entries');
});

test('navigation timeout → cached home, and that page stays all-old (cache-first) for its modules', async () => {
  const sw = makeSw();
  await sw.seed(HOME, 'old page');
  await sw.seed(`${SCOPE}src/main.js`, 'old main');
  let resolveNav;
  sw.setFetch(r => (r.mode === 'navigate' ? new Promise(ok => { resolveNav = ok; }) : Promise.resolve(res(`new ${r.url}`))));
  const nav = sw.dispatch(`${SCOPE}?seed=3`, { mode: 'navigate', resultingClientId: 'old-tab' });
  await tick();
  sw.fireTimers();
  assert.equal((await nav.response).body, 'old page');
  // 舊頁面的 module：用快取（舊），即使網路有新版
  assert.equal((await sw.dispatch(`${SCOPE}src/main.js`, { clientId: 'old-tab' }).response).body, 'old main');
  // 別的（新）頁面：網路
  assert.equal((await sw.dispatch(`${SCOPE}src/main.js`, { clientId: 'new-tab' }).response).body, `new ${SCOPE}src/main.js`);
  // 逾時之後網路才回來：照樣存起來，下次就是新版
  resolveNav(res('late new page'));
  await Promise.all(nav.waits);
  assert.equal(sw.cache().get(HOME).body, 'late new page');
});

test('assets never fall back to cache on slowness, only on a real network error', async () => {
  const sw = makeSw();
  await sw.seed(`${SCOPE}style.css`, 'old css');
  let resolveCss;
  sw.setFetch(() => new Promise(ok => { resolveCss = ok; }));
  const slow = sw.dispatch(`${SCOPE}style.css`);
  let settled = false;
  slow.response.then(() => { settled = true; });
  await tick();
  sw.fireTimers();
  await tick();
  assert.equal(settled, false, 'still waiting for the network');
  resolveCss(res('new css'));
  assert.equal((await slow.response).body, 'new css');
  await Promise.all(slow.waits);
  assert.equal(sw.cache().get(`${SCOPE}style.css`).body, 'new css');
  sw.setFetch(() => Promise.reject(new TypeError('offline')));
  assert.equal((await sw.dispatch(`${SCOPE}style.css`).response).body, 'new css');
  await assert.rejects(sw.dispatch(`${SCOPE}nope.js`).response);
});

test('offline navigation with nothing cached rejects; with a cached home serves it', async () => {
  const sw = makeSw();
  await assert.rejects(sw.dispatch(SCOPE, { mode: 'navigate' }).response);
  await sw.seed(HOME, 'home');
  assert.equal((await sw.dispatch(`${SCOPE}?debug=1`, { mode: 'navigate' }).response).body, 'home');
});
