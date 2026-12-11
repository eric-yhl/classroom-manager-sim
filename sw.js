// Service worker（PWA 離線玩）。只在 https 的正式網址（GitHub Pages）註冊；本機開發不註冊（main.js registerServiceWorker）。
// 策略（頁面一定「全舊」或「全新」，不會舊的 index.html 配新的 JS）：
// - 頁面（navigation）：網路優先（no-cache：跟伺服器確認有沒有新版）。網路錯誤或 4 秒沒回應 → 用快取的首頁，
//   並記下這個頁面（resultingClientId）：它之後的所有請求都「快取優先」，整頁都是舊版。
//   逾時之後網路還是回來的話，結果照樣存進快取（下次就是新版）。所有頁面（?seed=3、?utm=…）都存在同一個鍵（首頁）。
// - 其他檔案（ES modules、CSS、圖示）：網路優先、沒有逾時（慢也等），只有真的網路錯誤才用快取。拿到就存一份。
// 改了快取的結構、或拿掉了檔案就改 VERSION（舊的快取會在 activate 時整個刪掉；v3：拿掉每日挑戰的 core/daily.js）。
// 路徑全部相對於 sw.js 所在的位置（GitHub Pages 的子路徑 /classroom-manager-sim/ 也能用）。
const VERSION = 'v3';
const PREFIX = 'classroom-manager-sim-';
const CACHE = `${PREFIX}${VERSION}`;
const CORE = ['./', 'style.css', 'manifest.webmanifest', 'icons/icon-192.png'];
const NETWORK_TIMEOUT_MS = 4000;
const HOME = () => new URL('./', self.registration.scope).href; // 所有頁面共用的快取鍵
const oldClients = new Set(); // 用快取首頁打開的頁面：之後的請求都用快取（同一版）

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE)
      // cache: 'reload'：不要拿瀏覽器 HTTP 快取裡的舊檔案
      .then(c => Promise.all(CORE.map(u => {
        const req = new Request(new URL(u, self.registration.scope).href, { cache: 'reload' });
        return fetch(req).then(res => (res.ok ? c.put(u === './' ? HOME() : req.url, res) : null)).catch(() => {});
      })))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k.startsWith(PREFIX) && k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

// 頁面載入完把用到的檔案（ES modules、CSS、圖示）告訴我們：第一次開啟（還沒被 service worker 接管）也能存好，下次離線也能玩
self.addEventListener('message', event => {
  const d = event.data;
  if (d?.type !== 'precache' || !Array.isArray(d.urls)) return;
  const urls = d.urls.filter(u => typeof u === 'string' && new URL(u, self.location).origin === self.location.origin);
  event.waitUntil(caches.open(CACHE).then(c => Promise.all(urls.map(u => {
    const key = new URL(u, self.location).href === HOME() ? HOME() : u;
    return c.match(key).then(hit => hit || fetch(new Request(u, { cache: 'reload' })).then(res => (res.ok ? c.put(key, res) : null))).catch(() => {});
  }))));
});

const storable = res => res && res.ok && res.type === 'basic';

// 頁面：網路優先（4 秒逾時）→ 快取的首頁
async function navigate(event) {
  const cache = await caches.open(CACHE);
  const net = fetch(event.request, { cache: 'no-cache' });
  // 不管有沒有趕上，網路回來的新版都存起來
  const saved = net.then(res => (storable(res) ? cache.put(HOME(), res.clone()) : null)).catch(() => {});
  event.waitUntil(saved);
  let timer;
  const timeout = new Promise(resolve => { timer = setTimeout(() => resolve(null), NETWORK_TIMEOUT_MS); });
  const res = await Promise.race([net.catch(() => null), timeout]);
  clearTimeout(timer);
  if (res) return res;
  const home = await cache.match(HOME());
  if (home) {
    if (event.resultingClientId) oldClients.add(event.resultingClientId);
    return home;
  }
  return net; // 沒有快取：只能繼續等網路（或錯誤）
}

// 其他檔案
async function asset(event) {
  const cache = await caches.open(CACHE);
  const req = event.request;
  if (oldClients.has(event.clientId)) { // 用快取首頁打開的頁面：整頁用同一版
    const hit = await cache.match(req);
    if (hit) return hit;
  }
  try {
    const res = await fetch(req, { cache: 'no-cache' });
    if (storable(res)) event.waitUntil(cache.put(req, res.clone()).catch(() => {}));
    return res;
  } catch (e) {
    const hit = await cache.match(req);
    if (hit) return hit;
    throw e;
  }
}

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
  event.respondWith(req.mode === 'navigate' ? navigate(event) : asset(event));
});
