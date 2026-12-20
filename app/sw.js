// SequenNyar：オフラインで使えるようにする。中身を変えたら VERSION を上げる
const VERSION = 'sequennyar-v6';
const FILES = ['./', 'index.html', 'manifest.json', 'icon-192.png', 'icon-512.png', 'LICENSE.txt', 'nyar.js'];

self.addEventListener('install', (e) => {
  // 新しい版は待機させ、画面側で「更新しますか？」を確認してから切り替える
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(FILES)));
});
self.addEventListener('message', (e) => { if (e.data === 'SKIP_WAITING') self.skipWaiting(); });
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== VERSION).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin === location.origin) {
    // 画面はネット優先（つながらなければ保存した物）、それ以外は保存した物優先
    if (req.mode === 'navigate') {
      e.respondWith(fetch(req).then((r) => { const c = r.clone(); caches.open(VERSION).then((ca) => ca.put('index.html', c)); return r; })
        .catch(() => caches.match('index.html')));
    } else {
      e.respondWith(caches.match(req).then((hit) => hit || fetch(req)));
    }
  } else if (/fonts\.(googleapis|gstatic)\.com$/.test(url.hostname)) {
    // 文字（Google Fonts）：一度読んだら保存して、オフラインでも使う
    e.respondWith(caches.match(req).then((hit) => hit || fetch(req).then((r) => {
      if (r.ok || r.type === 'opaque') { const c = r.clone(); caches.open(VERSION).then((ca) => ca.put(req, c)); }
      return r;
    })));
  }
});
