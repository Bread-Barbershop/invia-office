import test from 'node:test';
import assert from 'node:assert/strict';

import { buildPayload, findTotal } from '../scripts/supabase-metrics.mjs';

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

test('DB 용량은 무료 플랜 500MB 한도 대비로 표기한다', () => {
  const payload = buildPayload({ stats });
  assert.equal(payload.source, 'supabase');
  assert.equal(payload.cost.unit, 'MB');
  assert.equal(payload.cost.used, 8.5);
  assert.equal(payload.cost.limit, 500);
  assert.equal(payload.items[0].value, '8.5 MB / 500 MB');
});

test('행 수·24시간 이벤트·테이블별 크기를 카드와 게이지 항목으로 만든다', () => {
  const payload = buildPayload({ stats });
  assert.equal(payload.items[1].value, '35행');
  assert.equal(payload.items[2].value, '35건');
  assert.deepEqual(
    payload.cost.items.map(i => [i.label, i.amount, i.detail]),
    [
      ['room_events', 0.25, '256 KB'],
      ['agent_keys', 0.02, '16 KB'],
    ]
  );
});

test('일별 이벤트 추이는 series.events 로, 토큰이 없으면 요청 계열 없이 올린다', () => {
  const payload = buildPayload({ stats, usage: null });
  assert.deepEqual(payload.series, [
    { date: '2026-11-30', events: 0 },
    { date: '2026-12-01', events: 35 },
  ]);
  assert.equal(payload.items.length, 3);
  assert.match(payload.note, /SUPABASE_ACCESS_TOKEN/);
});

test('Management API 요청 수는 같은 날짜 점에 합쳐 series.requests 로 붙는다', () => {
  const payload = buildPayload({
    stats,
    usage: {
      daily: [
        { date: '2026-11-30', requests: 120 },
        { date: '2026-12-01', requests: 80 },
      ],
      total: null,
      error: '',
    },
  });
  assert.deepEqual(payload.series.at(-1), { date: '2026-12-01', events: 35, requests: 80 });
  assert.equal(payload.items.at(-1).label, 'API 요청');
  assert.equal(payload.items.at(-1).value, '200');
  assert.equal(payload.seriesLabels.requests, 'API 요청');
});

test('누계가 있으면 일별 합 대신 누계를 쓴다', () => {
  const payload = buildPayload({
    stats,
    usage: { daily: [{ date: '2026-12-01', requests: 80 }], total: 12345, error: '' },
  });
  const item = payload.items.find(i => i.label === 'API 요청');
  assert.equal(item.value, '12,345');
  assert.equal(item.hint, '누계');
});

test('--days 보다 긴 추이는 뒤에서 자른다', () => {
  const rows = Array.from({ length: 10 }, (_, i) => ({ date: `2026-11-${String(20 + i).padStart(2, '0')}`, count: i }));
  const payload = buildPayload({ stats: { ...stats, events_7d: rows }, days: 3 });
  assert.equal(payload.series.length, 3);
  assert.equal(payload.series.at(-1).events, 9);
});

test('값이 비어도 0 으로 그린다(추이 없으면 series 생략)', () => {
  const payload = buildPayload({ stats: {} });
  assert.equal(payload.items[0].value, '0 MB / 500 MB');
  assert.equal(payload.series, undefined);
  assert.deepEqual(payload.cost.items, []);
});

test('findTotal 은 응답 어디에 있든 누계 숫자 하나를 찾는다', () => {
  assert.equal(findTotal({ result: [{ total_requests: 42 }] }), 42);
  assert.equal(findTotal({ data: { nested: { count: 7 } } }), 7);
  assert.equal(findTotal({ result: [{ other: 5 }] }), null);
});
