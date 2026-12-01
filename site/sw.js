// INVIA 피클 오피스 Service Worker
//
// 원칙
//  · 앱 셸(HTML·JS·CSS·JSON·웹매니페스트)은 Network-First.
//    항상 네트워크의 최신 버전을 먼저 받고, 네트워크가 실패했을 때만 캐시로 폴백한다.
//    (Cache-First 로 하면 대시보드를 고쳐 배포해도 옛 화면이 남는다.)
//  · 정적 이미지(site/assets/)는 Cache-First. 아이콘·아바타는 거의 바뀌지 않는다.
//  · Supabase(supabase.co) 등 다른 출처 요청은 절대 캐시하지 않고 그대로 통과시킨다.
//    현황·지시는 실시간 데이터라 캐시가 끼면 안 된다.

const VERSION = 'v1';
const CACHE = `invia-office-shell-${VERSION}`;

// 오프라인일 때 첫 화면이 뜨도록 미리 받아 둘 최소 셸.
const PRECACHE = [
  './',
  './index.html',
  './manifest.webmanifest',
  './styles.css',
  './app.js',
  './dashboard.js',
  './charts.js',
  './monitor.js',
  './reports.js',
  './format.js',
  './room-config.js',
  './store.js',
  './store.supabase.js',
  './supabase-config.js',
  './transcript.js',
  './connection-settings.js',
  './assets/icon-192.png',
];

// 워커 기준 상대 경로를 절대 URL 로 (캐시 키를 흔들리지 않게 고정).
const resolve = (path) => new URL(path, self.location.href).href;
const CACHE_PREFIX = 'invia-office-';
const SW_URL = resolve('./sw.js');

const isStaticAsset = (url) =>
  url.pathname.includes('/assets/') || /\.(png|jpe?g|webp|gif|svg|ico)$/i.test(url.pathname);

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE);
      // 한 파일이 404·네트워크 오류여도 설치는 끝나게 한다(부분 캐시라도 오프라인 폴백이 되도록).
      await Promise.all(
        PRECACHE.map((path) =>
          cache.add(new Request(resolve(path), { cache: 'reload' })).catch(() => {})
        )
      );
      await self.skipWaiting();
    })()
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(
        keys.filter((key) => key.startsWith(CACHE_PREFIX) && key !== CACHE).map((key) => caches.delete(key))
      );
      await self.clients.claim();
    })()
  );
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return; // 지시·상태 저장(POST/RPC)은 캐시 대상이 아니다.

  const url = new URL(request.url);
  // 다른 출처(Supabase API 등)는 손대지 않고 브라우저가 그대로 보내게 둔다 = PASS-THROUGH.
  if (url.origin !== self.location.origin) return;
  // sw.js 자체는 브라우저가 갱신을 관리한다.
  if (url.href === SW_URL) return;

  event.respondWith(isStaticAsset(url) ? cacheFirst(request) : networkFirst(request));
});

/** 앱 셸: 네트워크 우선, 실패하면 캐시. */
async function networkFirst(request) {
  const cache = await caches.open(CACHE);
  try {
    // no-cache: HTTP 캐시에 기대지 않고 매번 서버에 최신 여부를 확인한다(ETag 304 는 그대로 빠르다).
    const response = await fetch(request, { cache: 'no-cache' });
    if (response && response.ok && response.type === 'basic') {
      // 화면 이동은 쿼리스트링이 붙어도 같은 셸로 저장한다.
      const key = request.mode === 'navigate' ? resolve('./') : request;
      await cache.put(key, response.clone());
    }
    return response;
  } catch (error) {
    const cached =
      (await cache.match(request, { ignoreSearch: true })) ||
      (request.mode === 'navigate' ? await cache.match(resolve('./'), { ignoreSearch: true }) : undefined) ||
      (await cache.match(resolve('./index.html'), { ignoreSearch: true }));
    if (cached) return cached;
    throw error;
  }
}

/** 정적 이미지: 캐시 우선, 없으면 받아서 저장. */
async function cacheFirst(request) {
  const cache = await caches.open(CACHE);
  const cached = await cache.match(request, { ignoreSearch: true });
  if (cached) return cached;
  const response = await fetch(request);
  if (response && response.ok && response.type === 'basic') {
    await cache.put(request, response.clone());
  }
  return response;
}
