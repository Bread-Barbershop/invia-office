#!/usr/bin/env node
/**
 * Supabase DB 용량·행 수·트래픽 → 대시보드 `metrics.updated` payload (source: "supabase")
 *
 * 두 곳에서 값을 읽는다.
 *  1) 프로젝트 DB 안의 RPC `room_db_stats()`  (supabase/migrations/0007_db_stats.sql)
 *       - db_bytes      pg_database_size()            → 무료 플랜 500MB 한도 대비 사용량
 *       - event_count   room_events 총 행 수
 *       - events_24h    최근 24시간 이벤트 수
 *       - events_7d     최근 7일 일별 이벤트 수  → series.events
 *       - tables        public 테이블별 크기       → cost.items
 *     이 경로만으로도 대시보드 카드·게이지·추이가 모두 채워진다(토큰 불필요).
 *  2) (선택) Supabase Management API — `SUPABASE_ACCESS_TOKEN` 이 있을 때만
 *       - GET /v1/projects/{ref}/analytics/endpoints/usage.api-counts?interval=1d
 *           → 일별 REST·Auth·Realtime·Storage 요청 수 → series.requests
 *       - GET /v1/projects/{ref}/analytics/endpoints/usage.api-requests-count
 *           → API 요청 누계(응답에 숫자 하나로 있는 경우만)
 *     토큰이 없으면 이 두 호출을 건너뛰고 DB 값만 올린다.
 *     주의: egress(외부 전송) 바이트는 Management API 의 프로젝트 단위 엔드포인트에 없다.
 *           (청구서에만 프로젝트별로 나뉘어 있다.) 그래서 여기서는 요청 수와 DB 용량을 올린다.
 *
 * 사용법:
 *   node scripts/supabase-metrics.mjs --dry-run        # payload 만 출력
 *   node scripts/supabase-metrics.mjs --out /tmp/s.json
 *   node scripts/supabase-metrics.mjs --post           # 대시보드에 올리기
 *   node scripts/supabase-metrics.mjs --self-test      # 네트워크 없이 변환 로직 점검
 *   node scripts/supabase-metrics.mjs --print-stats    # RPC 원본 응답만 보기
 *
 * 환경변수:
 *   SUPABASE_URL            https://<ref>.supabase.co            (필수)
 *   SUPABASE_ANON_KEY       publishable(anon) 키                  (필수)
 *   ROOM_KEY                입장키(x-room-key) — 있으면 이걸로   (ROOM_KEY 또는 AGENT_KEY 하나 필수)
 *   AGENT_KEY               에이전트 키(x-agent-key) — ROOM_KEY 가 없을 때
 *   SUPABASE_ACCESS_TOKEN   Management API PAT(선택, analytics_usage_read)
 *   SUPABASE_PROJECT_REF    기본: SUPABASE_URL 의 호스트 첫 조각
 *   SUPABASE_DB_LIMIT_BYTES 기본: 524288000 (무료 플랜 500MB)
 *   ROOM_MEETING_ID         기본: dashboard  (대시보드 지표와 같은 칸에 쌓는다)
 *
 * `--post` 는 REST `rpc/room_append` 로 바로 올린다(room-poll.sh 의 회의 ID 해석을 거치지 않아
 * meeting.created 이벤트가 없어도 된다). service_role(secret) 키는 쓰지 않는다.
 */
import { writeFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const env = process.env;
const args = process.argv.slice(2);
const has = name => args.includes(name);
const valueOf = (name, fallback) => {
  const i = args.indexOf(name);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};

const DAYS = Math.min(30, Math.max(1, Number(valueOf('--days', '7')) || 7));
const URL_BASE = String(env.SUPABASE_URL || '').replace(/\/+$/, '');
const ANON = env.SUPABASE_ANON_KEY || '';
const ROOM_KEY = env.ROOM_KEY || '';
const AGENT_KEY = env.AGENT_KEY || '';
const TOKEN = env.SUPABASE_ACCESS_TOKEN || '';
const MEETING = env.ROOM_MEETING_ID || 'dashboard';
const MB = 1024 * 1024;
const num = v => (typeof v === 'number' && Number.isFinite(v) ? v : Number(String(v ?? '').replace(/[^\d.-]/g, '')));
const round1 = n => Math.round(n * 10) / 10;
const round2 = n => Math.round(n * 100) / 100;
const fmtInt = n => String(Math.round(Number(n) || 0)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
const toMb = bytes => (Number(bytes) || 0) / MB;

const refFromUrl = url => {
  try {
    return new URL(url).hostname.split('.')[0];
  } catch {
    return '';
  }
};
const REF = env.SUPABASE_PROJECT_REF || refFromUrl(URL_BASE);

/* ------------------------------------------------------------ 값 읽기 */

function supabaseHeaders() {
  const headers = {
    apikey: ANON,
    Authorization: `Bearer ${ANON}`,
    'Content-Type': 'application/json',
    Accept: 'application/json',
  };
  if (AGENT_KEY) headers['x-agent-key'] = AGENT_KEY;
  if (ROOM_KEY) headers['x-room-key'] = ROOM_KEY;
  return headers;
}

/** room_db_stats() 원본 JSON */
export async function fetchDbStats({ url = URL_BASE, headers } = {}) {
  if (!url) throw new Error('SUPABASE_URL 이 없습니다.');
  const res = await fetch(`${url}/rest/v1/rpc/room_db_stats`, {
    method: 'POST',
    headers: headers || supabaseHeaders(),
    body: '{}',
  });
  const text = await res.text();
  if (!res.ok) {
    const hint =
      res.status === 404
        ? ' — supabase/migrations/0007_db_stats.sql 을 이 프로젝트에 먼저 적용하세요.'
        : res.status === 403 || res.status === 401
          ? ' — ROOM_KEY(입장키) 또는 AGENT_KEY(에이전트 키)가 유효한지 확인하세요.'
          : '';
    throw new Error(`room_db_stats ${res.status}${hint} ${text.slice(0, 200)}`);
  }
  const data = JSON.parse(text);
  return Array.isArray(data) ? data[0] : data;
}

async function managementGet(path) {
  const res = await fetch(`https://api.supabase.com${path}`, {
    headers: { Authorization: `Bearer ${TOKEN}`, Accept: 'application/json' },
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`${res.status} ${text.slice(0, 200)}`);
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

/** 응답 어디에 있든 '누계'로 읽을 수 있는 숫자 하나를 찾는다(형식이 바뀌어도 안전하게). */
export function findTotal(json) {
  const KEYS = new Set(['total', 'total_requests', 'total_api_requests', 'api_requests', 'count', 'requests']);
  const queue = [json];
  let seen = 0;
  while (queue.length && seen < 500) {
    const cur = queue.shift();
    seen += 1;
    if (!cur || typeof cur !== 'object') continue;
    for (const [key, value] of Object.entries(cur)) {
      if (typeof value === 'number' && Number.isFinite(value) && KEYS.has(key.toLowerCase())) return value;
      if (value && typeof value === 'object') queue.push(value);
    }
  }
  return null;
}

/** Management API 로 일별 요청 수·누계를 읽는다. 토큰이 없거나 실패하면 null. */
export async function fetchUsage({ ref = REF, token = TOKEN } = {}) {
  if (!ref) return { error: '프로젝트 ref 를 알 수 없습니다(SUPABASE_PROJECT_REF).', daily: [], total: null };
  if (!token) return null;
  const out = { daily: [], total: null, error: '' };
  try {
    const counts = await managementGet(`/v1/projects/${ref}/analytics/endpoints/usage.api-counts?interval=1d`);
    for (const row of Array.isArray(counts?.result) ? counts.result : []) {
      const date = String(row?.timestamp || row?.date || '').slice(0, 10);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
      const requests = ['total_rest_requests', 'total_auth_requests', 'total_realtime_requests', 'total_storage_requests']
        .reduce((sum, key) => sum + (Number(row?.[key]) || 0), 0);
      out.daily.push({ date, requests });
    }
    out.daily.sort((a, b) => a.date.localeCompare(b.date));
  } catch (err) {
    out.error = `usage.api-counts: ${err.message || err}`;
  }
  try {
    out.total = findTotal(await managementGet(`/v1/projects/${ref}/analytics/endpoints/usage.api-requests-count`));
  } catch (err) {
    out.error = [out.error, `usage.api-requests-count: ${err.message || err}`].filter(Boolean).join(' / ');
  }
  return out;
}

/* ---------------------------------------------------- payload 로 바꾸기 */

/** room_db_stats() (+ Management API) → metrics.updated payload */
export function buildPayload({ stats, usage = null, limitBytes = 524288000, days = DAYS, url = URL_BASE } = {}) {
  const s = stats || {};
  const limitMb = round1(toMb(limitBytes));
  const usedMb = round1(toMb(s.db_bytes));
  const eventCount = Number(s.event_count) || 0;
  const events24h = Number(s.events_24h) || 0;

  // 일별 이벤트 추이 — 값이 없거나 비어 있으면 빈 series 로 두고 items 만 올린다.
  const eventRows = (Array.isArray(s.events_7d) ? s.events_7d : [])
    .map(row => ({ date: String(row?.date || '').slice(0, 10), events: Number(row?.count) || 0 }))
    .filter(row => /^\d{4}-\d{2}-\d{2}$/.test(row.date))
    .sort((a, b) => a.date.localeCompare(b.date));

  // Management API 요청 수를 날짜로 합쳐 같은 점에 얹는다.
  const requestByDate = new Map();
  for (const row of Array.isArray(usage?.daily) ? usage.daily : []) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(row?.date || ''))) continue;
    requestByDate.set(row.date, (requestByDate.get(row.date) || 0) + (Number(row.requests) || 0));
  }
  const dates = [...new Set([...eventRows.map(r => r.date), ...requestByDate.keys()])].sort();
  const trimmed = dates.slice(-days);
  const series = trimmed.map(date => {
    const point = { date };
    const found = eventRows.find(r => r.date === date);
    if (found) point.events = found.events;
    if (requestByDate.has(date)) point.requests = requestByDate.get(date);
    return point;
  });

  const tables = (Array.isArray(s.tables) ? s.tables : [])
    .map(t => ({ name: String(t?.name || ''), bytes: Number(t?.bytes) || 0 }))
    .filter(t => t.name)
    .sort((a, b) => b.bytes - a.bytes);

  const requestTotal = Number.isFinite(Number(usage?.total)) && usage?.total !== null
    ? Number(usage.total)
    : requestByDate.size
      ? [...requestByDate.values()].reduce((a, b) => a + b, 0)
      : null;

  const items = [
    { label: 'DB 용량', value: `${usedMb} MB / ${limitMb} MB`, hint: '무료 플랜 한도' },
    { label: 'room_events', value: `${fmtInt(eventCount)}행`, hint: '총 행 수' },
    { label: '24시간 이벤트', value: `${fmtInt(events24h)}건` },
    ...(requestTotal !== null
      ? [{ label: 'API 요청', value: fmtInt(requestTotal), hint: usage?.total !== null && usage?.total !== undefined ? '누계' : `최근 ${requestByDate.size}일 합` }]
      : []),
  ];

  const noteParts = [
    requestTotal !== null
      ? 'DB 용량·행 수는 DB 실측값 · API 요청 수는 Management API 집계(≈1분 지연)'
      : 'DB 용량·행 수는 DB 실측값 · API 요청 수는 SUPABASE_ACCESS_TOKEN 추가 시 자동으로 붙습니다',
  ];
  if (usage?.error) noteParts.push(`Management API 일부 실패: ${usage.error}`.slice(0, 160));

  return {
    source: 'supabase',
    label: 'Supabase',
    items,
    url: REF ? `https://supabase.com/dashboard/project/${REF}` : 'https://supabase.com/dashboard',
    note: noteParts.join(' · '),
    ...(series.length ? { series, seriesLabels: { events: '이벤트', requests: 'API 요청' } } : {}),
    cost: {
      used: usedMb,
      limit: limitMb,
      unit: 'MB',
      label: 'DB 용량',
      period: `무료 플랜 ${limitMb} MB`,
      itemsLabel: '테이블별 크기',
      items: tables.map(t => ({
        label: t.name,
        amount: round2(toMb(t.bytes)),
        detail: t.bytes < MB ? `${Math.max(1, Math.round(t.bytes / 1024))} KB` : `${round2(toMb(t.bytes))} MB`,
      })),
      note: `이벤트 ${fmtInt(eventCount)}행 · 최근 24시간 ${fmtInt(events24h)}행`,
    },
  };
}

/* -------------------------------------------------------------- 올리기 */

/** 대시보드에 metrics.updated 한 건 추가 (rpc/room_append). */
export async function postEvent(payload, { url = URL_BASE, meeting = MEETING, eventId = randomUUID(), headers } = {}) {
  const body = {
    p_key: ROOM_KEY && !AGENT_KEY ? ROOM_KEY : null,
    p_id: eventId,
    p_meeting_id: meeting,
    p_type: 'metrics.updated',
    p_payload: payload,
  };
  const res = await fetch(`${url}/rest/v1/rpc/room_append`, {
    method: 'POST',
    headers: headers || supabaseHeaders(),
    body: JSON.stringify(body),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`room_append ${res.status} ${text.slice(0, 300)} (이벤트 ID ${eventId})`);
  const row = JSON.parse(text);
  return { eventId, sequence: Array.isArray(row) ? row[0]?.sequence : row?.sequence, actor: row?.actor_id };
}

/* ------------------------------------------------------------- self-test */

function selfTest() {
  const stats = {
    db_bytes: 8_912_896, // 8.5 MB
    db_limit_bytes: 524288000,
    event_count: 35,
    events_24h: 35,
    events_7d: [
      { date: '2026-11-30', count: 0 },
      { date: '2026-12-01', count: 35 },
    ],
    tables: [
      { name: 'room_events', bytes: 262144 },
      { name: 'agent_keys', bytes: 16384 },
    ],
  };
  const usage = {
    daily: [
      { date: '2026-11-30', requests: 120 },
      { date: '2026-12-01', requests: 80 },
    ],
    total: null,
    error: '',
  };
  const [withUsage] = [buildPayload({ stats, usage, limitBytes: 524288000 })];
  const noUsage = buildPayload({ stats, usage: null, limitBytes: 524288000 });
  const empty = buildPayload({ stats: {}, usage: null });
  const tiny = buildPayload({
    stats: { db_bytes: 1024, event_count: 0, events_24h: 0, events_7d: [], tables: [{ name: 'room_keys', bytes: 8192 }] },
  });
  const checks = [
    [withUsage.source === 'supabase', 'source 는 supabase'],
    [withUsage.items[0].value === '8.5 MB / 500 MB', 'DB 용량을 500MB 한도 대비로 표기'],
    [withUsage.items[1].value === '35행', 'room_events 총 행 수'],
    [withUsage.items[2].value === '35건', '24시간 이벤트 수'],
    [withUsage.cost.unit === 'MB' && withUsage.cost.limit === 500, 'cost 는 MB 단위·500 한도'],
    [withUsage.cost.used === 8.5, 'cost.used 는 사용 MB'],
    [withUsage.cost.items[0].label === 'room_events' && withUsage.cost.items[0].detail === '256 KB', '테이블별 크기 → cost.items'],
    [withUsage.series.at(-1).events === 35 && withUsage.series.at(-1).requests === 80, '이벤트·요청을 같은 날짜 점에 합침'],
    [noUsage.series.at(-1).requests === undefined, '토큰 없으면 요청 계열 없음'],
    [noUsage.items.length === 3, '토큰 없으면 API 요청 칩 없음'],
    [noUsage.note.includes('SUPABASE_ACCESS_TOKEN'), '토큰 없을 때 안내 문구'],
    [empty.items[0].value === '0 MB / 500 MB', '값이 없어도 0 으로 표기'],
    [Array.isArray(empty.series) === false, '추이가 없으면 series 생략'],
    [tiny.cost.items[0].detail === '8 KB', '작은 테이블은 KB 로 표기'],
    [JSON.stringify(withUsage).includes('"requests":120'), '11-30 요청도 series 에 남음'],
  ];
  let failed = 0;
  for (const [ok, msg] of checks) {
    console.log(`${ok ? 'ok  ' : 'FAIL'} - ${msg}`);
    if (!ok) failed += 1;
  }
  console.log(failed ? `\n${failed} FAILED` : '\nALL PASSED');
  process.exit(failed ? 1 : 0);
}

/* ------------------------------------------------------------------ main */

async function main() {
  if (has('--self-test')) return selfTest();

  if (!URL_BASE || !ANON) {
    console.error(
      'SUPABASE_URL 과 SUPABASE_ANON_KEY 가 필요합니다.\n' +
        '  site/supabase-config.js 의 값(공개 URL·publishable 키)을 그대로 쓰면 됩니다.\n' +
        '  키(입장키 또는 에이전트 키)는 ROOM_KEY / AGENT_KEY 환경변수로 넣으세요. 커밋 금지.'
    );
    process.exit(2);
  }
  if (!ROOM_KEY && !AGENT_KEY) {
    console.error(
      'ROOM_KEY(입장키, x-room-key) 또는 AGENT_KEY(에이전트 키, x-agent-key) 중 하나가 필요합니다.\n' +
        '  RPC room_db_stats 와 room_append 는 키가 유효할 때만 응답합니다.'
    );
    process.exit(2);
  }

  const stats = await fetchDbStats();
  if (has('--print-stats')) console.log(JSON.stringify(stats, null, 2));
  const usage = await fetchUsage();
  if (usage?.error) console.error(`Management API: ${usage.error} (DB 값만으로 계속합니다)`);

  const payload = buildPayload({
    stats,
    usage,
    limitBytes: Number(env.SUPABASE_DB_LIMIT_BYTES || 524288000),
    days: DAYS,
  });

  if (has('--out')) {
    const file = valueOf('--out', '');
    if (!file) {
      console.error('--out 뒤에 저장할 경로가 필요합니다.');
      process.exit(2);
    }
    await writeFile(file, `${JSON.stringify(payload, null, 2)}\n`, 'utf8');
    console.error(`저장: ${file}`);
  }

  if (has('--post')) {
    const result = await postEvent(payload);
    console.error(`올렸습니다: #${result.sequence ?? '?'} (${result.eventId})`);
  }

  if (has('--dry-run') || has('--post') || has('--out')) {
    if (!has('--post')) console.log(JSON.stringify(payload, null, 2));
    return;
  }
  console.log(JSON.stringify(payload, null, 2));
}

const isMain = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];

if (isMain) {
  main().catch(err => {
    console.error(String(err?.message || err));
    process.exit(1);
  });
}
