/*
 * 生路 · Service Worker
 * 策略：同源请求网络优先，失败时回退缓存；首次安装时完整预缓存核心资源。
 * 这样在线时总能拿到最新版本，断网或弱网时仍能打开逃生方案。
 */
const CACHE_NAME = 'shenglu-v1.3.0';

const CORE_ASSETS = [
  './',
  './index.html',
  './styles.css',
  './app.js',
  './engine.js',
  './icons.js',
  './data/guides.js',
  './data/dialects.js',
  './audio/manifest.js',
  './manifest.webmanifest',
  './assets/topo.svg',
  './icons/icon.svg',
  './icons/icon-maskable.svg',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
  './icons/apple-touch-icon.png'
];

self.addEventListener('install', function (event) {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then(function (cache) { return cache.addAll(CORE_ASSETS); })
      .then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener('activate', function (event) {
  event.waitUntil(
    caches.keys()
      .then(function (keys) {
        return Promise.all(keys.filter(function (key) { return key !== CACHE_NAME; }).map(function (key) {
          return caches.delete(key);
        }));
      })
      .then(function () { return self.clients.claim(); })
  );
});

self.addEventListener('fetch', function (event) {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  // API 请求（在线方言语音及状态）不走 Service Worker 缓存：避免陈旧状态与音频缓存膨胀。
  if (url.pathname === '/api' || url.pathname.indexOf('/api/') === 0) return;

  event.respondWith((async function () {
    const cache = await caches.open(CACHE_NAME);
    try {
      const response = await fetch(request);
      if (response && response.ok) {
        cache.put(request, response.clone());
      }
      return response;
    } catch (err) {
      const cached = await cache.match(request, { ignoreSearch: true });
      if (cached) return cached;
      if (request.mode === 'navigate') {
        const fallback = (await cache.match('./index.html')) || (await cache.match('./'));
        if (fallback) return fallback;
      }
      return new Response('离线状态下无法加载该资源。', {
        status: 503,
        headers: { 'Content-Type': 'text/plain; charset=utf-8' }
      });
    }
  })());
});
