// Service worker（PWA 離線玩）。只在 https 的正式網址（GitHub Pages）註冊；本機開發不註冊（main.js registerServiceWorker）。
// 策略：同網站的 GET 一律「網路優先」（no-cache：跟伺服器確認有沒有新版），拿到就順便存一份；
// 網路不通（或 4 秒沒回應）才用快取的版本。所以部署新版之後，有網路就一定拿到新檔案，不會卡在舊版。
// 改了快取的結構才需要改 VERSION（舊的快取會在 activate 時刪掉）；平常部署不用改。
// 路徑全部相對於 sw.js 所在的位置（GitHub Pages 的子路徑 /classroom-manager-sim/ 也能用）。
const VERSION = 'v1';
const PREFIX = 'classroom-manager-sim-';
const CACHE = `${PREFIX}${VERSION}`;
const CORE = ['./', 'index.html', 'style.css', 'manifest.webmanifest', 'icons/icon-192.png'];
const NETWORK_TIMEOUT_MS = 4000;

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE)
      .then(c => c.addAll(CORE).catch(() => {})) // 有一個抓不到也沒關係：之後打開頁面時會再存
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
  event.waitUntil(caches.open(CACHE).then(c => Promise.all(urls.map(u => c.match(u).then(hit => hit || c.add(u)).catch(() => {})))));
});

function withTimeout(promise, ms) {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('timeout')), ms);
    promise.then(v => { clearTimeout(t); resolve(v); }, e => { clearTimeout(t); reject(e); });
  });
}

async function networkFirst(request) {
  const cache = await caches.open(CACHE);
  try {
    const res = await withTimeout(fetch(request, { cache: 'no-cache' }), NETWORK_TIMEOUT_MS);
    if (res.ok && res.type === 'basic') cache.put(request, res.clone()).catch(() => {});
    return res;
  } catch (e) {
    const hit = await cache.match(request, { ignoreSearch: true });
    if (hit) return hit;
    // 頁面（例如 ./?seed=3）離線：給首頁
    if (request.mode === 'navigate') {
      const home = (await cache.match('./')) ?? (await cache.match('index.html'));
      if (home) return home;
    }
    throw e;
  }
}

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
  event.respondWith(networkFirst(req));
});
