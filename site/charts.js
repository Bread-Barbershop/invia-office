/**
 * 인라인 SVG 차트 — 빌드 도구·외부 CDN 없이 문자열만 돌려준다.
 *
 * 모든 차트는 viewBox + width:100% 로 그려 화면 폭에 맞춰 줄어들고,
 * 값은 <title> 로 마우스를 올리면 보이며, 값 라벨도 함께 찍는다.
 */
import { esc } from './format.js';

/** 계열 색. 첫 색은 화면 기본 초록(--green)과 맞춘다. */
export const CHART_COLORS = ['#4b603b', '#c07a35', '#587d90', '#8a6bb1', '#b0574f'];

const num = v => (typeof v === 'number' ? v : Number(String(v ?? '').replace(/[^\d.-]/g, '')));

/** 1234 → 1,234 (로케일과 무관하게 같은 결과) */
export function fmtInt(value) {
  const v = Math.round(num(value));
  if (!Number.isFinite(v)) return '0';
  return String(v).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

/** 16.814 → $16.81 */
export const fmtUsd = value => {
  const v = num(value);
  return Number.isFinite(v) ? `$${v.toFixed(2)}` : '$0.00';
};

/** 축 최댓값을 보기 좋은 수(1·2·5·10 × 10^n)로 올린다. */
function niceMax(max) {
  if (!(max > 0)) return 1;
  const base = 10 ** Math.floor(Math.log10(max));
  const n = max / base;
  const step = n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10;
  return step * base;
}

/** "2026-11-24" → "11. 24." */
export function shortDate(value) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(value ?? ''));
  return m ? `${Number(m[2])}. ${String(Number(m[3])).padStart(2, '0')}.` : String(value ?? '');
}

/**
 * 꺾은선(면적) 추이 그래프.
 *   labels : x축 라벨(날짜)
 *   series : [{ key, label, values: (number|null)[], color? }]
 */
export function lineChart({
  labels = [],
  series = [],
  height = 210,
  ariaLabel = '추이 그래프',
  fillFirst = true,
} = {}) {
  const W = 720;
  const H = height;
  const padL = 48;
  const padR = 16;
  const padT = 18;
  const padB = 28;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;
  const n = Math.max(labels.length, ...series.map(s => s.values?.length || 0), 0);
  if (!n || !series.length)
    return `<p class="chart-empty">아직 그릴 값이 없습니다.</p>`;

  const all = series.flatMap(s => (s.values || []).filter(v => Number.isFinite(v)));
  const yMax = niceMax(all.length ? Math.max(...all) : 0);
  const xAt = i => padL + (n <= 1 ? plotW / 2 : (i / (n - 1)) * plotW);
  const yAt = v => padT + plotH - (v / yMax) * plotH;

  const grid = [0, 0.25, 0.5, 0.75, 1]
    .map(t => {
      const v = yMax * t;
      const y = yAt(v);
      return `<line class="chart-grid" x1="${padL}" x2="${W - padR}" y1="${y.toFixed(
        1
      )}" y2="${y.toFixed(1)}"/><text class="chart-tick" x="${padL - 8}" y="${(
        y + 4
      ).toFixed(1)}" text-anchor="end">${esc(fmtInt(v))}</text>`;
    })
    .join('');

  const step = Math.max(1, Math.ceil(n / 6));
  const xLabels = labels
    .map((l, i) =>
      i % step === 0 || i === n - 1
        ? `<text class="chart-tick" x="${xAt(i).toFixed(1)}" y="${H - 8}" text-anchor="middle">${esc(
            shortDate(l)
          )}</text>`
        : ''
    )
    .join('');

  const bodies = series
    .map((s, si) => {
      const color = s.color || CHART_COLORS[si % CHART_COLORS.length];
      const pts = (s.values || [])
        .map((v, i) => (Number.isFinite(v) ? [xAt(i), yAt(v), v, i] : null))
        .filter(Boolean);
      if (!pts.length) return '';
      const line = pts.map(p => `${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(' ');
      const area =
        si === 0 && fillFirst && pts.length > 1
          ? `<polygon class="chart-area" fill="${color}" points="${padL},${padT + plotH} ${line} ${(
              pts.at(-1)[0]
            ).toFixed(1)},${padT + plotH}"/>`
          : '';
      const dots =
        n <= 40
          ? pts
              .map(
                p =>
                  `<circle class="chart-dot" cx="${p[0].toFixed(1)}" cy="${p[1].toFixed(
                    1
                  )}" r="2.6" fill="${color}"><title>${esc(shortDate(labels[p[3]]))} · ${esc(
                    s.label || s.key
                  )} ${esc(fmtInt(p[2]))}</title></circle>`
              )
              .join('')
          : '';
      const last = pts.at(-1);
      const lastLabel =
        si === 0
          ? `<text class="chart-last" x="${(last[0] - 6).toFixed(1)}" y="${(
              last[1] - 9
            ).toFixed(1)}" text-anchor="end" fill="${color}">${esc(fmtInt(last[2]))}</text>`
          : '';
      return `<g data-series="${esc(s.key || s.label || '')}">${area}<polyline class="chart-line" fill="none" stroke="${color}" points="${line}"/>${dots}${lastLabel}</g>`;
    })
    .join('');

  return `<svg class="chart-svg" data-chart="line" data-points="${n}" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(
    ariaLabel
  )}" preserveAspectRatio="xMidYMid meet">${grid}${xLabels}${bodies}</svg>`;
}

/** 막대 그래프. values 가 null/0 인 칸은 비워 둔다. */
export function barChart({ labels = [], values = [], height = 170, ariaLabel = '막대 그래프', color = CHART_COLORS[0], unit = '' } = {}) {
  const W = 720;
  const H = height;
  const padL = 48;
  const padR = 16;
  const padT = 22;
  const padB = 28;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;
  const n = values.length;
  if (!n) return '<p class="chart-empty">아직 그릴 값이 없습니다.</p>';
  const nums = values.filter(v => Number.isFinite(v));
  const yMax = niceMax(nums.length ? Math.max(...nums) : 0);
  const slot = plotW / n;
  const barW = Math.max(3, Math.min(46, slot * 0.62));
  const yAt = v => padT + plotH - (v / yMax) * plotH;

  const grid = [0, 0.5, 1]
    .map(t => {
      const v = yMax * t;
      const y = yAt(v);
      return `<line class="chart-grid" x1="${padL}" x2="${W - padR}" y1="${y.toFixed(
        1
      )}" y2="${y.toFixed(1)}"/><text class="chart-tick" x="${padL - 8}" y="${(
        y + 4
      ).toFixed(1)}" text-anchor="end">${esc(fmtInt(v))}</text>`;
    })
    .join('');

  const bars = values
    .map((v, i) => {
      const cx = padL + slot * (i + 0.5);
      const label = labels[i] ?? '';
      const tick =
        n <= 16
          ? `<text class="chart-tick" x="${cx.toFixed(1)}" y="${H - 9}" text-anchor="middle">${esc(
              shortDate(label)
            )}</text>`
          : '';
      if (!Number.isFinite(v) || v <= 0) return tick;
      const y = yAt(v);
      const h = Math.max(1.5, padT + plotH - y);
      const valueLabel =
        n <= 16
          ? `<text class="chart-value" x="${cx.toFixed(1)}" y="${(y - 5).toFixed(
              1
            )}" text-anchor="middle">${esc(unit === '$' ? fmtUsd(v) : fmtInt(v))}</text>`
          : '';
      return `<g data-bar="${esc(label)}"><rect class="chart-bar" x="${(cx - barW / 2).toFixed(
        1
      )}" y="${y.toFixed(1)}" width="${barW.toFixed(1)}" height="${h.toFixed(
        1
      )}" rx="3" fill="${color}"><title>${esc(shortDate(label))} · ${esc(
        unit === '$' ? fmtUsd(v) : `${fmtInt(v)}${unit}`
      )}</title></rect>${valueLabel}${tick}</g>`;
    })
    .join('');

  return `<svg class="chart-svg" data-chart="bar" data-points="${n}" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(
    ariaLabel
  )}" preserveAspectRatio="xMidYMid meet">${grid}${bars}</svg>`;
}

/** 월 누적 사용량 게이지(반원 호).
 *  unit  : '$' 면 달러, 그 밖에는 숫자 뒤에 그대로 붙는 단위(예: 'MB')
 *  format: 값 표시를 직접 바꿀 때 넘기는 함수 (value|max) => string
 */
export function gauge({ value = 0, max = 1, label = '', sub = '', unit = '$', format = null } = {}) {
  const v = num(value);
  const m = num(max);
  const pct = m > 0 ? Math.min(100, Math.max(0, (v / m) * 100)) : 0;
  const r = 80;
  const len = Math.PI * r;
  const base = n => (unit === '$' ? fmtUsd(n) : unit ? `${fmtInt(n)}${unit}` : fmtInt(n));
  const fmt = typeof format === 'function' ? format : base;
  const shown = fmt(v);
  const shownMax = fmt(m);
  const color = pct >= 90 ? '#b0574f' : pct >= 70 ? '#c07a35' : CHART_COLORS[0];
  return `<svg class="chart-svg gauge-svg" data-chart="gauge" data-percent="${pct.toFixed(
    1
  )}" viewBox="0 0 200 128" role="img" aria-label="${esc(`${label} ${shown} / ${shownMax}`)}">
    <path d="M20 105 A80 80 0 0 1 180 105" fill="none" stroke="#e8e4d6" stroke-width="16" stroke-linecap="round"/>
    <path d="M20 105 A80 80 0 0 1 180 105" fill="none" stroke="${color}" stroke-width="16" stroke-linecap="round"
      stroke-dasharray="${((pct / 100) * len).toFixed(1)} ${len.toFixed(1)}"/>
    <text class="gauge-value" x="100" y="92" text-anchor="middle">${esc(shown)}</text>
    <text class="gauge-max" x="100" y="114" text-anchor="middle">/ ${esc(shownMax)}</text>
    <text class="gauge-pct" x="100" y="40" text-anchor="middle">${pct.toFixed(0)}%</text>
    ${sub ? `<text class="gauge-sub" x="100" y="126" text-anchor="middle">${esc(sub)}</text>` : ''}
  </svg>`;
}

/** 카드 안에 넣는 작은 추이선. */
export function sparkline({ values = [], width = 150, height = 30, color = CHART_COLORS[0] } = {}) {
  const nums = values.map(v => (Number.isFinite(v) ? v : null));
  const present = nums.filter(v => v !== null);
  if (present.length < 2) return '';
  const max = Math.max(...present, 1);
  const min = Math.min(...present, 0);
  const span = max - min || 1;
  const xAt = i => (nums.length <= 1 ? 0 : (i / (nums.length - 1)) * (width - 4)) + 2;
  const yAt = v => height - 3 - ((v - min) / span) * (height - 6);
  const pts = nums
    .map((v, i) => (v === null ? null : `${xAt(i).toFixed(1)},${yAt(v).toFixed(1)}`))
    .filter(Boolean)
    .join(' ');
  const lastIndex = nums.map((v, i) => (v === null ? -1 : i)).filter(i => i >= 0).at(-1);
  return `<svg class="spark-svg" data-chart="spark" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" aria-hidden="true" focusable="false"><polyline fill="none" stroke="${color}" stroke-width="1.8" points="${pts}"/>${
    lastIndex >= 0
      ? `<circle cx="${xAt(lastIndex).toFixed(1)}" cy="${yAt(nums[lastIndex]).toFixed(
          1
        )}" r="2.2" fill="${color}"/>`
      : ''
  }</svg>`;
}
