/**
 * 관제 화면 — `metrics.updated` 이벤트의 추이(series)를 인라인 SVG 그래프로 그린다.
 *
 * source 별로 payload 를 읽어 아래를 그린다(있을 때만).
 *   items        : [{ label, value, hint }]              요약 칩
 *   series       : [{ date, <숫자 필드들> }]              일별 추이
 *   seriesLabels : { key: '표시 이름' }                    계열 이름(없으면 기본 이름)
 *   unit         : '명' | '%' | '$' 등                     값 단위
 *   cost         : { used, limit, label, period, items: [{ label, amount, detail }] }
 *   links        : [{ path, title, visits, pageviews, firstSeen, series: [{ date, visits }] }]
 *   linkBase     : 'https://invia.co.kr'                  링크 바로가기 기준 주소
 *
 * Vercel(방문자·페이지뷰·비용·초대장 링크)뿐 아니라 Threads(source: "threads")처럼
 * 임의의 source 가 올린 series 도 같은 규칙으로 그린다.
 */
import { esc, agoText } from './format.js';
import {
  CHART_COLORS,
  barChart,
  fmtInt,
  fmtUsd,
  gauge,
  lineChart,
  sparkline,
} from './charts.js';

/** 계열 기본 이름. payload.seriesLabels 로 덮어쓸 수 있다. */
const KEY_LABELS = {
  visits: '방문자',
  visitors: '방문자',
  pageviews: '페이지뷰',
  views: '조회수',
  impressions: '노출',
  reactions: '반응',
  likes: '좋아요',
  replies: '답글',
  reposts: '리포스트',
  shares: '공유',
  followers: '팔로워',
  profileViews: '프로필 방문',
  clicks: '링크 클릭',
  linkClicks: '링크 클릭',
  reach: '도달',
  cost: '비용($)',
  spend: '비용($)',
  events: '이벤트',
  requests: 'API 요청',
  apiRequests: 'API 요청',
  dbBytes: 'DB 용량',
};

/** 그래프에 먼저 올릴 계열 순서. */
const KEY_ORDER = [
  'visits',
  'visitors',
  'pageviews',
  'views',
  'impressions',
  'reach',
  'reactions',
  'likes',
  'replies',
  'reposts',
  'shares',
  'clicks',
  'linkClicks',
  'profileViews',
  'followers',
  'requests',
  'events',
];

const labelOf = (key, labels = {}) =>
  labels[key] || KEY_LABELS[key] || String(key).replace(/([a-z])([A-Z])/g, '$1 $2');

/** "1,234" · "$16.81" · "57%" 같은 문자열도 숫자로 읽는다. */
function toNumber(value) {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (value === null || value === undefined || value === '') return null;
  const cleaned = String(value).replace(/[^\d.-]/g, '');
  if (!cleaned || cleaned === '-' || cleaned === '.') return null;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : null;
}

const isDate = value => /^\d{4}-\d{2}-\d{2}/.test(String(value ?? ''));

/** series 배열을 { date, ...숫자필드 } 로 정리하고 날짜순으로 정렬한다. */
function cleanSeries(raw) {
  if (!Array.isArray(raw)) return [];
  const rows = [];
  for (const point of raw) {
    if (!point || typeof point !== 'object') continue;
    const date = isDate(point.date)
      ? String(point.date).slice(0, 10)
      : isDate(point.timestamp)
        ? String(point.timestamp).slice(0, 10)
        : '';
    if (!date) continue;
    const row = { date };
    for (const [key, value] of Object.entries(point)) {
      if (key === 'date' || key === 'timestamp') continue;
      const n = toNumber(value);
      if (n !== null) row[key] = n;
    }
    rows.push(row);
  }
  return rows.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
}

/** series 가 없거나 1점뿐이면, 쌓인 metrics.updated 이벤트의 숫자 items 로 추이를 만든다. */
function seriesFromHistory(entries) {
  const labels = [];
  for (const e of entries) {
    for (const item of e.payload?.items || []) {
      if (item?.label && toNumber(item.value) !== null && !labels.includes(item.label))
        labels.push(item.label);
    }
  }
  const keys = labels.slice(0, 3);
  if (!keys.length || entries.length < 2) return [];
  const points = [];
  for (const e of entries) {
    const at = String(e.createdAt || '').slice(0, 10);
    if (!isDate(at)) continue;
    const row = { date: at };
    for (const key of keys) {
      const item = (e.payload?.items || []).find(x => x?.label === key);
      const n = toNumber(item?.value);
      if (n !== null) row[key] = n;
    }
    if (Object.keys(row).length > 1) points.push(row);
  }
  return cleanSeries(points);
}

/** series 안의 숫자 필드 목록(날짜 제외). */
function seriesKeys(points) {
  const keys = [];
  for (const point of points)
    for (const [key, value] of Object.entries(point)) {
      if (key === 'date') continue;
      if (typeof value === 'number' && !keys.includes(key)) keys.push(key);
    }
  return keys.sort((a, b) => {
    const ai = KEY_ORDER.indexOf(a);
    const bi = KEY_ORDER.indexOf(b);
    return (ai < 0 ? 99 : ai) - (bi < 0 ? 99 : bi);
  });
}

const sliceRange = (points, range) =>
  range > 0 && points.length > range ? points.slice(-range) : points;

function deltaChip(points, key) {
  const values = points.map(p => p[key]).filter(v => typeof v === 'number');
  if (values.length < 2) return '';
  const last = values.at(-1);
  const prev = values.at(-2);
  const diff = last - prev;
  if (!diff) return '<span class="delta flat">±0</span>';
  const cls = diff > 0 ? 'up' : 'down';
  const arrow = diff > 0 ? '▲' : '▼';
  const shown = Number.isInteger(diff) ? fmtInt(Math.abs(diff)) : Math.abs(diff).toFixed(2);
  return `<span class="delta ${cls}">${arrow} ${esc(shown)}</span>`;
}

function legend(keys, labels) {
  return `<ul class="chart-legend">${keys
    .map(
      (key, i) =>
        `<li><i style="background:${CHART_COLORS[i % CHART_COLORS.length]}"></i>${esc(
          labelOf(key, labels)
        )}</li>`
    )
    .join('')}</ul>`;
}

function itemsRow(items) {
  if (!Array.isArray(items) || !items.length) return '';
  return `<ul class="monitor-items">${items
    .map(
      item =>
        `<li><small>${esc(item?.label || '')}</small><b>${esc(item?.value ?? '')}</b>${
          item?.hint ? `<em>${esc(item.hint)}</em>` : ''
        }</li>`
    )
    .join('')}</ul>`;
}

/** cost.unit 에 맞는 값 표기. 없거나 '$' 면 달러. */
function unitFormatter(unit) {
  const u = String(unit ?? '').trim();
  if (!u || u === '$') return fmtUsd;
  if (u === 'MB' || u === 'GB' || u === 'KB') {
    return n => `${n >= 100 ? Math.round(n) : Math.round(n * 10) / 10} ${u}`;
  }
  return n => `${fmtInt(n)}${u}`;
}

/** 비용·용량: 게이지 + 항목별 막대 + 일별 사용액 막대. */
function costBlock(cost, points, range) {
  if (!cost || typeof cost !== 'object') return '';
  const used = toNumber(cost.used);
  const limit = toNumber(cost.limit);
  const unit = String(cost.unit ?? '').trim();
  const fmtAmount = unitFormatter(unit);
  const items = Array.isArray(cost.items) ? cost.items.filter(Boolean) : [];
  const costPoints = sliceRange(
    points.filter(p => typeof p.cost === 'number'),
    range
  );
  const top = items
    .map(item => ({ ...item, amount: toNumber(item.amount) ?? 0 }))
    .sort((a, b) => b.amount - a.amount)
    .slice(0, 8);
  const maxAmount = top.length ? Math.max(...top.map(x => x.amount)) : 0;
  const rest = items.length - top.length;

  return `<div class="monitor-grid">
    <div class="monitor-card cost-gauge">
      <h3>${esc(cost.label || '이번 달 사용량')}</h3>
      ${
        Number.isFinite(used) && Number.isFinite(limit) && limit > 0
          ? gauge({
              value: used,
              max: limit,
              label: cost.label || '사용량',
              sub: cost.period || '',
              format: fmtAmount,
            })
          : `<p class="empty">사용액 기준이 없습니다.</p>`
      }
      ${cost.note ? `<p class="monitor-note">${esc(cost.note)}</p>` : ''}
    </div>
    <div class="monitor-card">
      <h3>${esc(cost.itemsLabel || (unit && unit !== '$' ? `항목별 ${unit}` : '항목별 사용액'))}</h3>
      ${
        top.length
          ? `<ul class="cost-items">${top
              .map(
                item => `<li>
            <span class="cost-name">${esc(item.label || '')}${
              item.detail ? `<em>${esc(item.detail)}</em>` : ''
            }</span>
            <span class="cost-bar"><i style="width:${Math.max(
              2,
              Math.round((item.amount / (maxAmount || 1)) * 100)
            )}%"></i></span>
            <b>${esc(fmtAmount(item.amount))}</b>
          </li>`
              )
              .join('')}</ul>${rest > 0 ? `<p class="monitor-note">외 ${rest}개 항목</p>` : ''}`
          : '<p class="empty">항목별 값이 없습니다.</p>'
      }
    </div>
  </div>
  ${
    costPoints.length > 1
      ? `<div class="monitor-card chart-card">
      <h3>일별 사용액 <small>${costPoints.length}일</small></h3>
      ${barChart({
        labels: costPoints.map(p => p.date),
        values: costPoints.map(p => p.cost),
        unit: '$',
        height: 180,
        ariaLabel: '일별 사용액 막대 그래프',
      })}
    </div>`
      : ''
  }`;
}

/** 초대장 링크 랭킹 + 링크별 추이. */
function linksBlock(links, linkBase, range) {
  if (!Array.isArray(links) || !links.length) return '';
  const base = String(linkBase || 'https://invia.co.kr').replace(/\/+$/, '');
  const rows = links
    .map(link => ({
      ...link,
      visits: toNumber(link.visits) ?? 0,
      pageviews: toNumber(link.pageviews) ?? null,
      path: String(link.path || ''),
    }))
    .filter(link => link.path)
    .sort((a, b) => b.visits - a.visits);
  const top = rows.slice(0, 10);
  const restVisits = rows.slice(10).reduce((sum, link) => sum + link.visits, 0);
  const max = top.length ? Math.max(...top.map(link => link.visits)) : 0;
  const latestDate = links
    .flatMap(link => (Array.isArray(link.series) ? link.series : []))
    .map(p => String(p?.date || ''))
    .filter(isDate)
    .sort()
    .at(-1);
  const now = latestDate ? Date.parse(latestDate) : Date.now();
  const isNew = link => {
    const t = Date.parse(link.firstSeen || '');
    return Number.isFinite(t) && now - t <= 7 * 86400000;
  };

  const sparkOf = link => {
    const points = cleanSeries(link.series).map(p => toNumber(p.visits) ?? 0);
    return points.length > 1 ? sparkline({ values: sliceRange(points, range) }) : '';
  };

  return `<div class="monitor-card chart-card">
    <h3>초대장 링크 방문자 <small>${esc(fmtInt(rows.length))}개 경로</small></h3>
    <ul class="link-rank">
      ${top
        .map(
          (link, i) => `<li>
        <span class="rank-no">${i + 1}</span>
        <a class="rank-path" href="${esc(base + link.path)}" target="_blank" rel="noopener noreferrer">${esc(
          link.title || link.path
        )}<em>${esc(link.path)}</em></a>
        <span class="rank-bar"><i style="width:${Math.max(
          3,
          Math.round((link.visits / (max || 1)) * 100)
        )}%"></i></span>
        <span class="rank-value">${esc(fmtInt(link.visits))}<small>명</small>${
          link.pageviews !== null ? `<em>${esc(fmtInt(link.pageviews))}pv</em>` : ''
        }</span>
        <span class="rank-trend">${sparkOf(link)}</span>
        ${isNew(link) ? '<span class="badge-new">신규</span>' : ''}
      </li>`
        )
        .join('')}
    </ul>
    ${restVisits > 0 ? `<p class="monitor-note">그 외 ${rows.length - top.length}개 경로 · 방문자 ${esc(fmtInt(restVisits))}명</p>` : ''}
    ${
      links.some(link => link.title)
        ? `<p class="monitor-note">이름이 붙은 초대장은 첫 방문 시점을 신규 기준(최근 7일)으로 표시합니다.</p>`
        : ''
    }
  </div>`;
}

/** source 하나를 그린다. */
function sourceBlock(entry, entries, range) {
  const payload = entry.payload || {};
  const label = payload.label || entry.source;
  const points = cleanSeries(payload.series);
  const basePoints = points.length > 1 ? points : seriesFromHistory(entries);
  const keys = seriesKeys(basePoints).filter(key => {
    // 비용은 별도 막대로 그리므로, 다른 계열이 있으면 선그래프에서 뺀다.
    if ((key === 'cost' || key === 'spend') && seriesKeys(basePoints).length > 1) return false;
    return true;
  });
  const shown = sliceRange(basePoints, range);
  const labels = payload.seriesLabels && typeof payload.seriesLabels === 'object' ? payload.seriesLabels : {};
  const lineSeries = keys.map((key, i) => ({
    key,
    label: labelOf(key, labels),
    color: CHART_COLORS[i % CHART_COLORS.length],
    values: shown.map(p => (typeof p[key] === 'number' ? p[key] : null)),
  }));
  const unit = String(payload.unit || '');
  const hasChart = lineSeries.some(s => s.values.some(v => typeof v === 'number'));

  const chips = keys
    .map(key => {
      const values = shown.map(p => p[key]).filter(v => typeof v === 'number');
      if (!values.length) return '';
      return `<span class="monitor-chip"><small>${esc(labelOf(key, labels))}</small><b>${esc(
        fmtInt(values.at(-1))
      )}${esc(unit)}</b>${deltaChip(shown, key)}</span>`;
    })
    .join('');

  return `<section class="monitor-block" data-source="${esc(entry.source)}">
    <div class="monitor-head">
      <div><h2>${esc(label)}</h2><small>${esc(entry.source)} · ${esc(
        agoText(entry.createdAt)
      )} 업데이트</small></div>
      ${
        /^https:\/\//.test(payload.url || '')
          ? `<a class="link" href="${esc(payload.url)}" target="_blank" rel="noopener noreferrer">원본 열기 ↗</a>`
          : ''
      }
    </div>
    ${itemsRow(payload.items)}
    ${chips ? `<div class="monitor-chips">${chips}</div>` : ''}
    ${
      hasChart
        ? `<div class="monitor-card chart-card">
      <h3>${esc(labelOf(keys[0], labels))} 추이 <small>${shown.length}일</small></h3>
      ${legend(lineSeries.map(s => s.key), labels)}
      ${lineChart({
        labels: shown.map(p => p.date),
        series: lineSeries,
        ariaLabel: `${label} ${lineSeries.map(s => s.label).join('·')} 추이 그래프`,
      })}
    </div>`
        : ''
    }
    ${costBlock(payload.cost, basePoints, range)}
    ${linksBlock(payload.links, payload.linkBase, range)}
    ${payload.note ? `<p class="monitor-note">${esc(payload.note)}</p>` : ''}
  </section>`;
}

/** series 를 올리는 방법 안내(값이 없을 때). */
function howTo() {
  return `<section class="panel">
    <h2>추이를 올리는 방법</h2>
    <p>에이전트가 <code>metrics.updated</code> 이벤트에 <code>series</code>·<code>links</code>를 담아 보내면 이 화면에 그래프가 그려집니다. Vercel·Threads·GitHub 무엇이든 <code>source</code>만 다르면 됩니다.</p>
    <pre>sh scripts/room-poll.sh --append metrics.updated '{"source":"threads","label":"Threads","series":[{"date":"2026-11-30","views":17290,"reactions":110,"followers":12},{"date":"2026-12-01","views":18120,"reactions":118,"followers":13}],"seriesLabels":{"views":"조회수","reactions":"반응","followers":"팔로워"},"items":[{"label":"30일 조회","value":"18,120"}]}'</pre>
    <p class="key-state">초대장 링크는 <code>links</code>에 <code>[{path,title,visits,pageviews,firstSeen,series}]</code>, 비용은 <code>cost</code>에 <code>{used,limit,items}</code>를 넣습니다. 자세한 규격은 README의 <a href="#관제-추이-그래프">관제 추이 그래프</a>를 보세요.</p>
  </section>`;
}

export function renderMonitorView({ history = [], metrics = [], range = 30, config = {} } = {}) {
  const entries = (Array.isArray(history) ? history : [])
    .map(e => ({
      source: String(e?.payload?.source || '기타'),
      createdAt: e?.createdAt || '',
      payload: e?.payload || {},
    }))
    .filter(e => e.payload && (e.payload.series || e.payload.links || e.payload.cost || e.payload.items));

  const order = (config.metricSources || []).map(s => s.id);
  const bySource = new Map();
  for (const entry of entries) {
    if (!bySource.has(entry.source)) bySource.set(entry.source, []);
    bySource.get(entry.source).push(entry);
  }
  const sources = [...bySource.entries()]
    .map(([source, list]) => [source, list.slice().sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)))])
    .sort((a, b) => {
      const ai = order.indexOf(a[0]);
      const bi = order.indexOf(b[0]);
      return (ai < 0 ? 99 : ai) - (bi < 0 ? 99 : bi);
    });

  if (!sources.length) return howTo();

  const hasTrend = entries.some(
    e => Array.isArray(e.payload.series) || Array.isArray(e.payload.links) || e.payload.cost
  );

  const blocks = sources
    .map(([source, list]) => sourceBlock(list.at(-1), list, range))
    .join('');

  const fallback = hasTrend
    ? ''
    : `<section class="panel"><p class="empty">지금 올라온 지표에는 <code>series</code>(추이)가 없어 요약 칩만 보여 줍니다. 위 규격대로 보내면 그래프가 그려집니다.</p>${
        metrics.length
          ? `<ul class="monitor-items">${metrics
              .flatMap(m => (m.items || []).map(item => `<li><small>${esc(m.label || m.source)} · ${esc(item.label)}</small><b>${esc(item.value)}</b></li>`))
              .join('')}</ul>`
          : ''
      }</section>`;

  return `<section class="monitor">
    <div class="monitor-toolbar">
      <div class="range-switch" role="group" aria-label="기간">
        <button type="button" data-range="7" aria-pressed="${range === 7 ? 'true' : 'false'}">최근 7일</button>
        <button type="button" data-range="30" aria-pressed="${range === 30 ? 'true' : 'false'}">최근 30일</button>
      </div>
      <span class="monitor-hint">${esc(String(sources.length))}개 소스 · 에이전트가 <code>metrics.updated</code>로 올린 값</span>
    </div>
    ${fallback}
    ${blocks}
  </section>`;
}
