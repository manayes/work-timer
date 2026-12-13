// 앱 파일을 바꾸면 이 버전 문자열도 함께 올린다.
const CACHE = 'study-timer-v24';
const ASSETS = [
  './',
  './index.html',
  './style.css',
  './app.js',
  './manifest.webmanifest',
  './icons/pomo5-192.png',
  './icons/pomo5-512.png',
  './icons/pomo5-apple-180.png',
];

// 설치할 때는 브라우저에 남은 예전 파일 말고 서버의 최신 파일을 받는다.
self.addEventListener('install', (e) => {
  e.waitUntil(
    caches.open(CACHE)
      .then((c) => c.addAll(ASSETS.map((u) => new Request(u, { cache: 'reload' }))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== self.location.origin) return;

  // 페이지와 설치 정보(manifest)는 인터넷이 되면 항상 서버의 최신 것을 쓰고,
  // 오프라인일 때만 저장된 것을 쓴다. (업데이트·아이콘 변경이 바로 반영되도록)
  if (req.mode === 'navigate' || url.pathname.endsWith('.webmanifest')) {
    e.respondWith((async () => {
      const cache = await caches.open(CACHE);
      try {
        const res = await fetch(req, { cache: 'no-store' });
        if (res.ok) cache.put(req, res.clone());
        return res;
      } catch {
        return (await cache.match(req, { ignoreSearch: true }))
          || (await cache.match('./'))
          || new Response('오프라인입니다.', { status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
      }
    })());
    return;
  }

  // 나머지 파일은 저장된 것으로 바로 열고, 뒤에서 새 버전을 받아 다음 실행 때 반영한다.
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const cached = await cache.match(req, { ignoreSearch: true });
    const fresh = fetch(req)
      .then((res) => { if (res.ok) cache.put(req, res.clone()); return res; })
      .catch(() => null);
    if (cached) { e.waitUntil(fresh); return cached; }
    return (await fresh) || new Response('오프라인입니다.', { status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
  })());
});
