// site/sw.js 의 캐시 전략을 검증한다. 브라우저 없이 Node 의 fetch/Request/Response 로
// Service Worker 전역(self·caches)을 흉내 내고, fetch 이벤트를 직접 던져 본다.
//
//   node --test tests/
//
// 지키려는 것
//  1. 앱 셸은 Network-First — 네트워크가 살아 있으면 항상 네트워크 응답을 쓰고, 그 응답을 캐시에 남긴다.
//  2. 네트워크가 죽었을 때만 캐시로 폴백한다(오프라인에서도 첫 화면이 뜬다).
//  3. Supabase 등 다른 출처 요청은 respondWith 로 가로채지 않는다(PASS-THROUGH, 캐시 금지).
//  4. assets/ 같은 정적 이미지는 Cache-First — 두 번째부터 네트워크를 타지 않는다.
//  5. activate 에서 이전 버전 캐시를 지우고 clients.claim() 을 부른다.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';

const ORIGIN = 'https://office.invia.co.kr';
const SW_URL = `${ORIGIN}/sw.js`;
const SOURCE = await readFile(new URL('../site/sw.js', import.meta.url), 'utf8');
// 캐시 이름은 sw.js 의 VERSION 에서 읽는다(v2 로 올려도 테스트가 따라간다).
const VERSION = /const VERSION = '([^']+)'/.exec(SOURCE)?.[1] || 'v1';
const SHELL_CACHE = `invia-office-shell-${VERSION}`;

const keyOf = (target) => new URL(typeof target === 'string' ? target : target.url).href;

/** Response.type 은 읽기 전용이고 실제 서비스 워커에서 same-origin 응답은 'basic' 이다. */
function basicResponse(body) {
  const response = new Response(body, { status: 200, headers: { 'content-type': 'text/html' } });
  Object.defineProperty(response, 'type', { value: 'basic' });
  return response;
}

class FakeCache {
  constructor(name) {
    this.name = name;
    this.map = new Map();
  }
  async put(target, response) {
    this.map.set(keyOf(target), response);
  }
  async add(target) {
    const response = await this.owner.fetch(target);
    this.map.set(keyOf(target), response);
    return response;
  }
  async match(target, options = {}) {
    const key = keyOf(target);
    if (this.map.has(key)) return this.map.get(key);
    if (options.ignoreSearch) {
      const bare = key.split('?')[0];
      for (const [candidate, response] of this.map) {
        if (candidate.split('?')[0] === bare) return response;
      }
    }
    return undefined;
  }
  async keys() {
    return [...this.map.keys()].map((url) => new Request(url));
  }
}

class FakeCaches {
  constructor(fetchImpl) {
    this.fetch = fetchImpl;
    this.stores = new Map();
  }
  async open(name) {
    if (!this.stores.has(name)) {
      const cache = new FakeCache(name);
      cache.owner = this;
      this.stores.set(name, cache);
    }
    return this.stores.get(name);
  }
  async keys() {
    return [...this.stores.keys()];
  }
  async delete(name) {
    return this.stores.delete(name);
  }
}

/** sw.js 를 워커 전역으로 실행하고, 등록된 핸들러와 호출 기록을 돌려준다. */
function loadWorker(fetchImpl) {
  const handlers = {};
  const calls = { skipWaiting: 0, claim: 0 };
  const fetched = [];
  const caches = new FakeCaches(async (target) => {
    const response = await fetchImpl(target);
    if (!response) throw new Error('network down');
    return response;
  });
  const sandbox = {
    self: {
      location: { href: SW_URL, origin: ORIGIN },
      addEventListener: (type, handler) => {
        handlers[type] = handler;
      },
      skipWaiting: async () => {
        calls.skipWaiting += 1;
      },
      clients: {
        claim: async () => {
          calls.claim += 1;
        },
      },
    },
    caches,
    fetch: async (target, init) => {
      fetched.push({ url: keyOf(target), init });
      return fetchImpl(target, init);
    },
    Request,
    Response,
    URL,
    Promise,
    console,
  };
  vm.runInNewContext(SOURCE, sandbox, { filename: 'sw.js' });

  const dispatch = (type, event = {}) => {
    const pending = [];
    handlers[type]({ ...event, waitUntil: (promise) => pending.push(promise) });
    return pending.length ? Promise.all(pending) : undefined;
  };

  const request = (url, init = {}) => {
    const { mode, ...rest } = init;
    const req = new Request(url.startsWith('http') ? url : `${ORIGIN}${url}`, rest);
    // Request 생성자는 mode: 'navigate' 를 거부한다(Node). 브라우저에서는 화면 이동에만 붙는다.
    if (mode) Object.defineProperty(req, 'mode', { value: mode });
    return req;
  };

  return { handlers, calls, caches, fetched, dispatch, request };
}

/** fetch 이벤트를 던지고 respondWith 로 넘어온 응답(없으면 undefined = PASS-THROUGH)을 기다린다. */
async function hit(worker, url, init) {
  const request = worker.request(url, init);
  let responded;
  worker.handlers.fetch({ request, respondWith: (value) => (responded = value) });
  if (!responded) return { intercepted: false };
  return { intercepted: true, response: await responded };
}

const online = (body = 'fresh') => async () => basicResponse(body);
const offline = () => async () => {
  throw new Error('network down');
};

test('install 은 셸을 미리 받아 두고 skipWaiting 을 부른다', async () => {
  const worker = loadWorker(online());
  await worker.dispatch('install');
  assert.equal(worker.calls.skipWaiting, 1);
  const shell = await worker.caches.open(SHELL_CACHE);
  const urls = (await shell.keys()).map((request) => request.url);
  assert.ok(urls.includes(`${ORIGIN}/`), 'start_url 이 캐시에 있어야 한다');
  assert.ok(urls.includes(`${ORIGIN}/index.html`));
  assert.ok(urls.includes(`${ORIGIN}/manifest.webmanifest`));
  assert.ok(urls.includes(`${ORIGIN}/sw.js`) === false, 'sw.js 자신은 캐시하지 않는다');
  assert.ok(urls.includes(`${ORIGIN}/assets/icon-192.png`));
});

test('앱 셸은 Network-First — 온라인이면 네트워크 응답을 쓰고 캐시를 갱신한다', async () => {
  // 미리 옛 화면을 캐시에 넣어 둔 상태를 만든다.
  const worker = loadWorker(online('new-build'));
  const shell = await worker.caches.open(SHELL_CACHE);
  await shell.put(`${ORIGIN}/`, basicResponse('old-build'));

  const { intercepted, response } = await hit(worker, '/', { mode: 'navigate' });
  assert.ok(intercepted);
  assert.equal(await response.text(), 'new-build', '네트워크가 살아 있으면 옛 캐시가 아니라 최신 화면이 와야 한다');
  const cached = await shell.match(`${ORIGIN}/`);
  assert.equal(await cached.text(), 'new-build', '최신 응답으로 캐시도 갱신된다');
});

test('앱 셸은 네트워크가 죽었을 때만 캐시로 폴백한다', async () => {
  const worker = loadWorker(offline());
  const shell = await worker.caches.open(SHELL_CACHE);
  await shell.put(`${ORIGIN}/`, basicResponse('offline-shell'));

  // 쿼리스트링이 붙은 화면 이동도 같은 셸로 응답한다.
  const { intercepted, response } = await hit(worker, '/?room=inv', { mode: 'navigate' });
  assert.ok(intercepted);
  assert.equal(await response.text(), 'offline-shell');
});

test('캐시도 없고 네트워크도 죽었으면 오류를 그대로 올린다', async () => {
  const worker = loadWorker(offline());
  let responded;
  worker.handlers.fetch({
    request: worker.request('/nothing-here.js'),
    respondWith: (value) => (responded = value),
  });
  await assert.rejects(() => Promise.resolve(responded));
});

test('Supabase(다른 출처) 요청은 가로채지 않는다 — PASS-THROUGH', async () => {
  const worker = loadWorker(online('data'));
  const { intercepted } = await hit(worker, 'https://jmufshxzngqbclgxitds.supabase.co/rest/v1/room_events?select=*');
  assert.equal(intercepted, false);
  assert.equal(worker.fetched.length, 0, 'Service Worker 가 대신 요청을 보내면 안 된다');
});

test('POST(지시 등 쓰기)는 캐시하지 않고 통과시킨다', async () => {
  const worker = loadWorker(online('ok'));
  const { intercepted } = await hit(worker, '/rest', { method: 'POST', body: '{}' });
  assert.equal(intercepted, false);
  assert.equal(worker.fetched.length, 0);
});

test('assets/ 이미지는 Cache-First — 두 번째부터 네트워크를 타지 않는다', async () => {
  let network = 0;
  const worker = loadWorker(async () => {
    network += 1;
    return basicResponse('png');
  });

  const first = await hit(worker, '/assets/avatar-gpt.webp');
  assert.equal(network, 1);
  assert.equal(await first.response.text(), 'png');

  const second = await hit(worker, '/assets/avatar-gpt.webp');
  assert.equal(network, 1, '캐시에 있으면 네트워크를 부르지 않는다');
  assert.equal(await second.response.text(), 'png');
});

test('activate 는 이전 버전 캐시를 지우고 clients.claim 을 부른다', async () => {
  const worker = loadWorker(online());
  await worker.caches.open('invia-office-shell-v0');
  await worker.caches.open(SHELL_CACHE);
  await worker.dispatch('activate');
  assert.equal(worker.calls.claim, 1);
  const names = await worker.caches.keys();
  assert.deepEqual(names, [SHELL_CACHE], '현재 버전만 남는다');
});
