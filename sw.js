// 같이 테트리스 서비스워커 (설치형 앱 + 오프라인 셸)
// · 정적 자산(index.html·아이콘·src/** ES 모듈)은 CACHE_VERSION 캐시에 미리 담고 cache-first 로 제공한다.
// · index.html(화면 이동)은 network-first → 실패 시 캐시로 연다(새 버전이 바로 보이게).
// · /api/** (대기실 · 랭킹)는 절대 캐시하지 않고 항상 네트워크로 보낸다. 목록만 여기 남겨 둔다.
// · CACHE_VERSION 은 빌드마다 올라가며, activate 때 이전 버전 캐시를 모두 지운다.
// ASSETS / API_FILES 목록은 tests/build_manifest.py 가 src/**·api/** 를 훑어 자동으로 채운다(빠짐없이 포함 검증).
const CACHE_VERSION = 'together-tetris-20270103-0055';

// <assets:begin>
// (tests/build_manifest.py 가 자동 생성 — src/**, api/** 를 빠짐없이 포함)
const ASSETS = [
  'index.html', 'sw.js', 'manifest.webmanifest', 'icon-192.png',
  'icon-512.png', 'icon-maskable-512.png', 'apple-touch-icon.png', 'favicon.ico',
  'og-image.png', 'version.json', './src/audio/bgm.js', './src/audio/duelsfx.js',
  './src/audio/sfx.js', './src/bot/bot.js', './src/config.js', './src/game/arena.js',
  './src/game/board.js', './src/game/coop.js', './src/game/duel.js', './src/game/engine.js',
  './src/game/items.js', './src/game/team.js', './src/leaderboard.js', './src/main.js',
  './src/net/lobby.js', './src/net/relay.js', './src/net/room.js', './src/state.js',
  './src/ui/canvas.js', './src/ui/duel.js', './src/ui/fx.js', './src/ui/input.js',
  './src/ui/keys.js', './src/ui/knights.js', './src/ui/panels.js', './src/ui/rail.js'
];
const API_FILES = [
  './api/_lib/lobby-store.js', './api/leaderboard.js', './api/lobby.js'
];
// <assets:end>

self.addEventListener('install', (e) => {
  e.waitUntil((async () => {
    try {
      const cache = await caches.open(CACHE_VERSION);
      await cache.addAll(ASSETS);
    } catch (err) {}
    await self.skipWaiting();
  })());
});
self.addEventListener('activate', (e) => e.waitUntil((async () => {
  try {
    const keys = await caches.keys();
    await Promise.all(keys.filter((k) => k !== CACHE_VERSION).map((k) => caches.delete(k)));
  } catch (err) {}
  await self.clients.claim();
})()));

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  let url;
  try { url = new URL(req.url); } catch (err) { return; }
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/')) return;        // 대기실·랭킹 API 는 항상 네트워크 (캐시 금지)
  if (req.mode === 'navigate') {
    e.respondWith(fetch(req).then((res) => {
      try { const copy = res.clone(); caches.open(CACHE_VERSION).then((c) => c.put('./index.html', copy)); } catch (err) {}
      return res;
    }).catch(() => caches.match('./index.html')));
    return;
  }
  e.respondWith(caches.match(req).then((hit) => {
    if (hit) return hit;
    return fetch(req).then((res) => {
      try { if (res && res.ok && res.type === 'basic') { const copy = res.clone(); caches.open(CACHE_VERSION).then((c) => c.put(req, copy)); } } catch (err) {}
      return res;
    });
  }));
});
