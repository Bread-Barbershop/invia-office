#!/usr/bin/env node
/**
 * Vercel 지표 → 대시보드 `metrics.updated` payload
 *
 * Vercel 공식 REST API 만 쓴다(브라우저 세션 불필요, 무인 실행 가능).
 *   GET /v1/query/web-analytics/visits/aggregate?by=day        일별 페이지뷰·방문자
 *   GET /v1/query/web-analytics/visits/aggregate?by=requestPath 경로별 방문자
 *   GET /v1/billing/charges                                    일별·항목별 사용액(FOCUS JSONL)
 *
 * 사용법:
 *   VERCEL_TOKEN=... node scripts/vercel-metrics.mjs --dry-run          # payload 만 출력
 *   VERCEL_TOKEN=... node scripts/vercel-metrics.mjs --out /tmp/v.json  # 파일로 저장
 *   VERCEL_TOKEN=... node scripts/vercel-metrics.mjs --post             # 대시보드에 올리기
 *   node scripts/vercel-metrics.mjs --self-test                         # 네트워크 없이 파싱 점검
 *
 * 토큰 만들기: vercel.com/account/tokens → Create Token
 *   이름 `invia-dashboard`, Scope `teambreds-projects`, Expiration 90일 권장.
 *   만든 토큰은 저장소에 넣지 말고 셸 환경변수나 .env(커밋 금지)에만 둔다.
 *
 * 환경변수: VERCEL_TOKEN(필수) · VERCEL_PROJECT(기본 teambred) ·
 *           VERCEL_TEAM(기본 teambreds-projects) · VERCEL_CREDIT_LIMIT(기본 20) ·
 *           VERCEL_LINK_BASE(기본 https://invia.co.kr) · ROOM_POLL(기본 scripts/room-poll.sh)
 */
import { execFile } from 'node:child_process';
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';

const run = promisify(execFile);
const env = process.env;
const API = 'https://api.vercel.com';
const PROJECT = env.VERCEL_PROJECT || 'teambred';
const TEAM = env.VERCEL_TEAM || 'teambreds-projects';
const CREDIT_LIMIT = Number(env.VERCEL_CREDIT_LIMIT || 20);
const LINK_BASE = (env.VERCEL_LINK_BASE || 'https://invia.co.kr').replace(/\/+$/, '');

const args = process.argv.slice(2);
const has = name => args.includes(name);
const valueOf = (name, fallback) => {
  const i = args.indexOf(name);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};
const DAYS = Number(valueOf('--days', '30'));
const TOKEN = env.VERCEL_TOKEN || '';

const round2 = n => Math.round(n * 100) / 100;
const day = ms => new Date(ms).toISOString().slice(0, 10);
const DAY = 86400000;

async function api(pathname) {
  const res = await fetch(`${API}${pathname}`, {
    headers: { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' },
  });
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(`${res.status} ${pathname} ${text.slice(0, 300)}`);
  }
  return res;
}

const scope = `projectId=${encodeURIComponent(PROJECT)}&slug=${encodeURIComponent(TEAM)}`;

/** 일별 + 경로별 방문자·페이지뷰 */
export async function collectAnalytics({ since, until }) {
  const daily = await (
    await api(
      `/v1/query/web-analytics/visits/aggregate?${scope}&since=${encodeURIComponent(
        since
      )}&until=${encodeURIComponent(until)}&by=day&limit=100`
    )
  ).json();
  const paths = await (
    await api(
      `/v1/query/web-analytics/visits/aggregate?${scope}&since=${encodeURIComponent(
        since
      )}&until=${encodeURIComponent(until)}&by=requestPath&limit=100`
    )
  ).json();

  const series = (daily.data || [])
    .map(row => ({
      date: String(row.timestamp || row.date || '').slice(0, 10),
      visits: Number(row.visitors ?? row.visits ?? 0),
      pageviews: Number(row.pageviews ?? 0),
    }))
    .filter(row => /^\d{4}-\d{2}-\d{2}$/.test(row.date));

  const links = (paths.data || [])
    .map(row => {
      const p = row.requestPath || row.path || row.key || '';
      return {
        path: String(p),
        title: row.title || '',
        visits: Number(row.visitors ?? row.visits ?? 0),
        pageviews: Number(row.pageviews ?? 0),
      };
    })
    .filter(row => row.path.startsWith('/i/'));

  return { series, links };
}

/** FOCUS 청구 내역(JSONL) → 일별·항목별 사용액 */
export function parseCharges(jsonl) {
  const byDay = new Map();
  const byMetric = new Map();
  for (const line of String(jsonl).split('\n')) {
    if (!line.trim()) continue;
    let row;
    try {
      row = JSON.parse(line);
    } catch {
      continue;
    }
    // 구독료(Purchase)는 크레딧과 별개라 인프라 사용액에서 뺀다.
    if (row.ChargeCategory && row.ChargeCategory !== 'Usage') continue;
    // Pro 크레딧이 적용된 행은 BilledCost 가 0 으로 내려온다(실제 사용액은 EffectiveCost).
    const cost = Number(row.EffectiveCost ?? row.BilledCost ?? 0);
    if (!Number.isFinite(cost) || cost === 0) continue;
    const date = String(row.ChargePeriodStart || '').slice(0, 10);
    // 항목명은 제품 ID(prod_...) 대신 사람이 읽는 ServiceName 을 먼저 쓴다.
    const name = String(row.ServiceName || row.SkuId || '기타');
    if (/^\d{4}-\d{2}-\d{2}$/.test(date)) byDay.set(date, (byDay.get(date) || 0) + cost);
    byMetric.set(name, (byMetric.get(name) || 0) + cost);
  }
  return {
    daily: [...byDay.entries()].sort(([a], [b]) => (a < b ? -1 : 1)).map(([date, amount]) => ({ date, amount: round2(amount) })),
    items: [...byMetric.entries()]
      .sort((a, b) => b[1] - a[1])
      .map(([label, amount]) => ({ label, amount: round2(amount) })),
  };
}

/** 두 수집 결과를 metrics.updated payload 두 개로 만든다. */
export function buildPayloads({ analytics, charges, creditLimit = CREDIT_LIMIT, linkBase = LINK_BASE }) {
  const series = analytics.series.map(row => {
    const cost = charges.daily.find(c => c.date === row.date);
    return cost ? { ...row, cost: cost.amount } : { ...row };
  });
  const used = round2(charges.items.reduce((sum, item) => sum + item.amount, 0));
  const links = (analytics.links || [])
    .filter(link => String(link.path || '').startsWith('/i/'))
    .sort((a, b) => (b.visits || 0) - (a.visits || 0));
  const last7 = analytics.series.slice(-7);
  const sum = key => last7.reduce((total, row) => total + (row[key] || 0), 0);

  const vercel = {
    source: 'vercel',
    label: 'Vercel',
    items: [
      { label: '페이지뷰', value: String(sum('pageviews')), hint: '최근 7일' },
      { label: '방문자', value: String(sum('visits')), hint: '일별 합(연인원)' },
      { label: '사용액', value: `$${used.toFixed(2)} / $${creditLimit}`, hint: '이번 청구 주기' },
    ],
    url: `https://vercel.com/${TEAM}/${PROJECT}/analytics`,
    note: 'Vercel Web Analytics · 일별 값은 수집 시점 기준',
    series,
    seriesLabels: { visits: '방문자', pageviews: '페이지뷰', cost: '비용($)' },
    cost: {
      used,
      limit: creditLimit,
      label: '이번 달 사용 크레딧',
      period: `${charges.daily.at(0)?.date || ''} ~`,
      items: charges.items.slice(0, 10),
    },
  };

  const invitations = {
    source: 'vercel-invitations',
    label: '초대장 링크',
    items: [
      { label: '경로', value: `${links.length}개`, hint: '최근 기간' },
      ...(links[0] ? [{ label: '1위', value: `${links[0].path} ${links[0].visits}명` }] : []),
    ],
    url: `https://vercel.com/${TEAM}/${PROJECT}/analytics?filter=requestPath`,
    note: '방문자(visitors) 기준 · 첫 방문일은 대시보드가 기억한 값만 표시',
    links: links.map(link => ({ ...link, firstSeen: link.firstSeen || '' })),
    linkBase,
  };

  return [vercel, invitations];
}

async function postEvent(payload) {
  const script = env.ROOM_POLL || path.join(path.dirname(new URL(import.meta.url).pathname), 'room-poll.sh');
  const { stdout } = await run('sh', [script, '--append', 'metrics.updated', JSON.stringify(payload)], {
    maxBuffer: 8 * 1024 * 1024,
  });
  return stdout.trim();
}

async function selfTest() {
  const analytics = {
    series: [
      { date: '2026-11-30', visits: 33, pageviews: 114 },
      { date: '2026-12-01', visits: 20, pageviews: 44 },
    ],
    links: [
      { path: '/i/7bUH', title: '', visits: 295, pageviews: 544 },
      { path: '/', title: '', visits: 317, pageviews: 445 },
    ],
  };
  const charges = parseCharges(
    [
      { ChargeCategory: 'Usage', BilledCost: 2.94, ChargePeriodStart: '2026-11-30T08:00:00.000Z', SkuId: 'Build CPU Minutes' },
      { ChargeCategory: 'Usage', BilledCost: 1.31, ChargePeriodStart: '2026-11-30T08:00:00.000Z', SkuId: 'Deployment Storage' },
      { ChargeCategory: 'Purchase', BilledCost: 20, ChargePeriodStart: '2026-11-24T08:00:00.000Z', SkuId: 'Pro' },
    ]
      .map(row => JSON.stringify(row))
      .join('\n')
  );
  const [vercel, invitations] = buildPayloads({ analytics, charges, creditLimit: 20 });
  // 회귀(한문철 @gim634 제보) — Pro 크레딧 적용 행은 BilledCost 가 0 으로 내려온다.
  const credit = parseCharges(
    [
      { ChargeCategory: 'Usage', BilledCost: 0, EffectiveCost: 16.41, ChargePeriodStart: '2026-12-01T00:00:00.000Z', SkuId: 'prod_AbC123', ServiceName: 'Fluid Active CPU' },
      { ChargeCategory: 'Usage', BilledCost: 0.5, ChargePeriodStart: '2026-12-01T00:00:00.000Z', SkuId: 'prod_NoName' },
    ]
      .map(row => JSON.stringify(row))
      .join('\n')
  );
  const checks = [
    [charges.items.reduce((s, i) => s + i.amount, 0) === 4.25, '구독료(Purchase) 제외 합계 4.25'],
    [charges.daily[0].date === '2026-11-30', '일별 날짜 정규화'],
    [vercel.series[0].cost === 4.25, '일별 series 에 cost 병합'],
    [invitations.links.length === 1 && invitations.links[0].path === '/i/7bUH', '/i/ 링크만 남김'],
    [vercel.items[0].value === '158', '최근 7일 페이지뷰 합'],
    [JSON.stringify(vercel).includes('Build CPU Minutes'), '항목 이름 보존'],
    [credit.items.find(i => i.label === 'Fluid Active CPU')?.amount === 16.41, 'BilledCost 0 이어도 EffectiveCost 로 집계'],
    [credit.daily[0]?.amount === 16.91, '크레딧 적용 행까지 일별 합계에 포함'],
    [credit.items.every(i => i.label !== 'prod_AbC123'), '항목명은 ServiceName 우선(제품 ID 대신)'],
    [credit.items.find(i => i.label === 'prod_NoName')?.amount === 0.5, 'ServiceName 없으면 SkuId 로 대체'],
  ];
  let failed = 0;
  for (const [ok, msg] of checks) {
    console.log(`${ok ? 'ok  ' : 'FAIL'} - ${msg}`);
    if (!ok) failed += 1;
  }
  console.log(failed ? `\n${failed} FAILED` : '\nALL PASSED');
  process.exit(failed ? 1 : 0);
}

async function main() {
  if (has('--self-test')) return selfTest();

  if (!TOKEN) {
    console.error(
      'VERCEL_TOKEN 이 없습니다.\n' +
        '  vercel.com/account/tokens → Create Token (Scope: ' +
        TEAM +
        ', Expiration 90일)\n' +
        '  만든 토큰은 셸 환경변수나 .env(커밋 금지)에만 두세요.\n' +
        '  토큰 없이도 브라우저 세션으로 같은 값을 읽을 수 있습니다(README의 관제 추이 그래프).'
    );
    process.exit(2);
  }

  const until = new Date();
  const since = new Date(until.getTime() - DAYS * DAY);
  const analytics = await collectAnalytics({ since: since.toISOString(), until: until.toISOString() });
  const chargesText = await (await api(`/v1/billing/charges?teamId=${encodeURIComponent(TEAM)}&from=${encodeURIComponent(
    since.toISOString()
  )}&to=${encodeURIComponent(until.toISOString())}`)).text();
  const charges = parseCharges(chargesText);
  const payloads = buildPayloads({ analytics, charges });

  const outFile = valueOf('--out', '');
  if (outFile) await writeFile(outFile, JSON.stringify(payloads, null, 2));
  if (has('--dry-run') || !has('--post')) console.log(JSON.stringify(payloads, null, 2));
  if (has('--post')) {
    for (const payload of payloads) {
      const result = await postEvent(payload);
      console.log(`${payload.source} → ${result || 'ok'}`);
    }
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch(error => {
    console.error(`수집 실패: ${error.message || error}`);
    process.exit(1);
  });
}
