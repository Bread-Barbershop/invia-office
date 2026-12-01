/**
 * 리포트 화면 — `report.published` 이벤트로 발행된 분석 리포트를 모아 보여 준다.
 *
 * 규격(meeting_id = 'dashboard')
 *   payload.report_date  : 'YYYY-MM-DD'
 *   payload.report_type  : insights | reply | conversion | evening_audit | channel
 *   payload.slot_time    : 'HH:MM'
 *   payload.title        : 선택(없으면 유형·날짜·시각으로 만든다)
 *   payload.summary      : 3~5줄 요약(문자열, 줄바꿈 허용)
 *   payload.content_md   : 전문 마크다운
 *   payload.metrics_json : 주요 수치·판정(객체, 선택)
 *   payload.created_by   : 'hanmuncheol' (없으면 이벤트 actorId)
 *
 * 같은 (report_date, report_type, slot_time)으로 여러 번 다시 발행할 수 있다.
 * 그때는 가장 최신 sequence를 대표로 세우고, 카드 안에서 이전 버전을 골라 볼 수 있다.
 *
 * 이 파일은 저장소·상태를 직접 만지지 않는다. app.js가 이벤트에서 만든 값만 받아
 * HTML 문자열을 돌려준다(대시보드·관제 화면과 같은 방식).
 */
import { agoText, dateText, esc } from './format.js';

export const REPORT_TYPES = [
  { id: 'insights', label: '인사이트' },
  { id: 'reply', label: '답글' },
  { id: 'conversion', label: '전환' },
  { id: 'evening_audit', label: '저녁검수' },
  { id: 'channel', label: '채널' },
];

const TYPE_LABELS = new Map(REPORT_TYPES.map(t => [t.id, t.label]));
const TYPE_IDS = new Set(TYPE_LABELS.keys());

/** 유형 id → 화면 이름. 모르는 값은 그대로 보여 준다. */
export const reportTypeLabel = value => {
  const id = String(value || '').trim();
  if (!id) return '리포트';
  return TYPE_LABELS.get(id) || id;
};

/** 유형 id → 카드 배지에 쓰는 클래스 접미사(영문·숫자만). */
const typeClass = value => {
  const id = String(value || '').trim();
  return TYPE_IDS.has(id) ? id : 'other';
};

const AUTHOR_LABELS = { hanmuncheol: '한문철' };

/** 작성자 표기: 알려진 id는 이름으로, 없으면 actorId, 둘 다 없으면 한문철. */
export const reportAuthor = (createdBy, actorId) => {
  const raw = String(createdBy || actorId || '').trim();
  if (!raw) return AUTHOR_LABELS.hanmuncheol;
  return AUTHOR_LABELS[raw] || raw;
};

/* ------------------------------------------------------------- 값 정리 */

const pad = n => String(n).padStart(2, '0');

/** 'YYYY-MM-DD' 또는 ISO 문자열 → 'YYYY-MM-DD' (읽을 수 없으면 ''). */
function reportDate(value) {
  const raw = String(value ?? '').trim();
  if (!raw) return '';
  const exact = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw);
  if (exact) return raw;
  const parsed = Date.parse(raw);
  if (!Number.isFinite(parsed)) return '';
  const d = new Date(parsed);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** 'HH:MM' (또는 'H:MM'·'HH:MM:SS') → 'HH:MM' (읽을 수 없으면 ''). */
function slotTime(value) {
  const m = /^(\d{1,2}):(\d{2})/.exec(String(value ?? '').trim());
  if (!m) return '';
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h > 23 || min > 59) return '';
  return `${pad(h)}:${pad(min)}`;
}

/** metrics_json 을 [{label, value}] 칩 목록으로 펴 준다(객체는 한 단계씩). */
function flattenMetrics(value, prefix = '', out = [], depth = 0) {
  if (value === null || value === undefined || value === '') return out;
  if (typeof value !== 'object') {
    out.push({ label: prefix || '값', value: String(value) });
    return out;
  }
  if (Array.isArray(value)) {
    const simple = value.every(v => v === null || typeof v !== 'object');
    out.push({
      label: prefix || '값',
      value: simple ? value.map(String).join(', ') : `${value.length}건`,
    });
    return out;
  }
  const entries = Object.entries(value);
  if (!entries.length) return out;
  if (depth >= 2) {
    out.push({ label: prefix || '값', value: JSON.stringify(value) });
    return out;
  }
  for (const [key, inner] of entries) {
    flattenMetrics(inner, prefix ? `${prefix} · ${key}` : key, out, depth + 1);
  }
  return out;
}

export function reportMetrics(value) {
  if (!value) return [];
  return flattenMetrics(value).slice(0, 12);
}

/* ------------------------------------------------------- 리포트 모으기 */

const versionNumber = event => {
  const n = Number(event?.sequence);
  if (Number.isFinite(n)) return n;
  const t = Date.parse(event?.createdAt || '');
  return Number.isFinite(t) ? t : 0;
};

/**
 * `report.published` 이벤트 목록 → 같은 (날짜·유형·시각)끼리 묶은 리포트 목록.
 * 각 항목은 대표(최신 sequence) 값과 `versions`(오래된 것 → 최신)를 함께 갖는다.
 * 정렬은 최신 날짜·시각 먼저.
 */
export function collectReports(events = []) {
  const groups = new Map();
  for (const event of Array.isArray(events) ? events : []) {
    if (event?.type !== 'report.published') continue;
    const p = event.payload || {};
    const date = reportDate(p.report_date) || reportDate(event.createdAt);
    const type = String(p.report_type || '').trim() || 'insights';
    const slot = slotTime(p.slot_time);
    const key = `${date}|${type}|${slot}`;
    const version = {
      id: event.id,
      sequence: versionNumber(event),
      createdAt: event.createdAt || '',
      title: String(p.title || '').trim(),
      summary: String(p.summary ?? '').trim(),
      contentMd: String(p.content_md ?? ''),
      metrics: reportMetrics(p.metrics_json),
      author: reportAuthor(p.created_by, event.actorId),
      date,
      type,
      slot,
    };
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(version);
  }

  return [...groups.entries()]
    .map(([key, versions]) => {
      versions.sort((a, b) => a.sequence - b.sequence);
      const latest = versions.at(-1);
      return {
        key,
        date: latest.date,
        type: latest.type,
        slot: latest.slot,
        author: latest.author,
        title: latest.title || defaultTitle(latest),
        summary: latest.summary,
        contentMd: latest.contentMd,
        metrics: latest.metrics,
        createdAt: latest.createdAt,
        sequence: latest.sequence,
        versions,
        revisionCount: versions.length,
      };
    })
    .sort((a, b) => {
      if (a.date !== b.date) return a.date < b.date ? 1 : -1;
      if (a.slot !== b.slot) return a.slot < b.slot ? 1 : -1;
      return b.sequence - a.sequence;
    });
}

function defaultTitle(version) {
  return [reportTypeLabel(version.type), version.date || '날짜 없음', version.slot]
    .filter(Boolean)
    .join(' · ');
}

/** 날짜 필터(`all` | `latest` | 'YYYY-MM-DD')와 유형 필터로 거른다. */
export function filterReports(reports = [], { date = 'all', type = 'all', latest = '' } = {}) {
  const latestDate = latest || reports[0]?.date || '';
  const wanted = date === 'latest' ? latestDate : date;
  return reports.filter(r => {
    if (type !== 'all' && r.type !== type) return false;
    if (wanted && wanted !== 'all' && r.date !== wanted) return false;
    return true;
  });
}

/* --------------------------------------------------------- 마크다운 렌더 */

/** URL로 쓸 수 있는 것만(스킴이 있는 http/https). */
const SAFE_URL = /^https?:\/\/[^\s"'<>]+$/i;

/** 이미 이스케이프한 href 안의 엔티티를 URL 문자로 되돌린다. */
const unescapeUrl = url =>
  String(url)
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>');

const looksLikeUrl = url => SAFE_URL.test(unescapeUrl(url));

/**
 * 한 줄 안의 서식(굵게·기울임·코드·링크)만 처리한다.
 * 원문은 먼저 HTML 이스케이프하고, 코드·링크는 자리표시자로 빼 두었다가 되돌린다.
 */
function inlineMarkup(text) {
  const codes = [];
  const links = [];
  const hold = (list, html) => {
    list.push(html);
    return `\u0001${list === codes ? 'c' : 'l'}${list.length - 1}\u0002`;
  };
  let s = String(text ?? '').replace(/[\u0000\u0001\u0002]/g, '');

  // 1) 인라인 코드 — 안쪽은 서식을 적용하지 않는다.
  s = s.replace(/`([^`\n]+)`/g, (_, code) => hold(codes, esc(code)));
  s = esc(s);

  // 2) [이름](https://…) 링크 — http/https만 링크로 만들고 나머지는 이름만 남긴다.
  s = s.replace(/\[([^\]\n]*)\]\(([^)\s]+)\)/g, (whole, label, href) =>
    looksLikeUrl(href)
      ? hold(
          links,
          `<a href="${esc(unescapeUrl(href))}" target="_blank" rel="noopener noreferrer">${
            label || esc(unescapeUrl(href))
          }</a>`
        )
      : label || whole
  );

  // 3) 맨 URL도 링크로. 문장 끝의 마침표·괄호는 주소에서 뺀다.
  s = s.replace(/(^|[\s(])(https?:\/\/[^\s<>"']+)/gi, (whole, before, url) => {
    let tail = '';
    let target = url;
    while (/[.,;:!?)\]]$/.test(target)) {
      tail = target.slice(-1) + tail;
      target = target.slice(0, -1);
    }
    if (!looksLikeUrl(target)) return whole;
    return `${before}${hold(
      links,
      `<a href="${esc(unescapeUrl(target))}" target="_blank" rel="noopener noreferrer">${target}</a>`
    )}${tail}`;
  });

  // 4) 굵게·기울임·취소선
  s = s
    .replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>')
    .replace(/__([^_\n]+)__/g, '<strong>$1</strong>')
    .replace(/~~([^~\n]+)~~/g, '<del>$1</del>')
    .replace(/(^|[\s(])\*([^*\n]+)\*(?=[\s).,!?:;]|$)/g, '$1<em>$2</em>')
    .replace(/(^|[\s(])_([^_\n]+)_(?=[\s).,!?:;]|$)/g, '$1<em>$2</em>');

  // 5) 자리표시자 되돌리기
  s = s.replace(/\u0001c(\d+)\u0002/g, (_, i) => `<code>${codes[Number(i)] ?? ''}</code>`);
  s = s.replace(/\u0001l(\d+)\u0002/g, (_, i) => links[Number(i)] ?? '');
  return s;
}

const listMarker = line => {
  const m = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/.exec(line);
  if (!m) return null;
  return {
    indent: m[1].replace(/\t/g, '  ').length,
    ordered: /\d/.test(m[2]),
    text: m[3],
  };
};

const isTableSeparator = line => {
  if (typeof line !== 'string' || !line.includes('-')) return false;
  const cells = tableCells(line);
  return cells.length > 0 && cells.every(cell => /^:?-{2,}:?$/.test(cell));
};

const tableCells = line =>
  String(line)
    .replace(/^\s*\|/, '')
    .replace(/\|\s*$/, '')
    .split('|')
    .map(cell => cell.trim());

const HEADINGS = ['h3', 'h4', 'h5', 'h6'];

/** 목록 한 덩어리(중첩 포함)를 읽어 HTML과 다음 줄 위치를 돌려준다. */
function parseList(lines, start) {
  const first = listMarker(lines[start]);
  const baseIndent = first.indent;
  const ordered = first.ordered;
  const items = [];
  let i = start;
  while (i < lines.length) {
    const marker = listMarker(lines[i]);
    if (marker && marker.indent <= baseIndent) {
      if (marker.ordered !== ordered || marker.indent !== baseIndent) break;
      const item = { text: marker.text, children: '' };
      items.push(item);
      i += 1;
      // 이어지는 줄(들여 쓴 문장)은 같은 항목에 붙인다.
      while (i < lines.length) {
        const line = lines[i];
        if (!line.trim()) {
          const next = lines.slice(i + 1).find(l => l.trim());
          if (next && (listMarker(next)?.indent ?? -1) >= baseIndent) {
            i += 1;
            continue;
          }
          break;
        }
        const nested = listMarker(line);
        if (nested) break;
        if (/^\s+/.test(line)) {
          item.text = `${item.text} ${line.trim()}`;
          i += 1;
          continue;
        }
        break;
      }
      // 더 깊은 목록은 이 항목의 자식으로.
      const deeper = i < lines.length ? listMarker(lines[i]) : null;
      if (deeper && deeper.indent > baseIndent) {
        const nested = parseList(lines, i);
        item.children = nested.html;
        i = nested.next;
      }
      continue;
    }
    if (!marker) {
      // 빈 줄 뒤에 같은 목록이 이어지면 계속 읽는다.
      if (!lines[i].trim()) {
        const next = lines.slice(i + 1).find(l => l.trim());
        if (next && (listMarker(next)?.indent ?? -1) >= baseIndent) {
          i += 1;
          continue;
        }
      }
      break;
    }
    break;
  }
  const tag = ordered ? 'ol' : 'ul';
  const html = `<${tag} class="md-list">${items
    .map(item => `<li>${inlineMarkup(item.text)}${item.children}</li>`)
    .join('')}</${tag}>`;
  return { html, next: i };
}

const startsBlock = (line, next) => {
  const t = String(line).trim();
  return (
    !t ||
    t.startsWith('```') ||
    /^#{1,6}\s/.test(t) ||
    /^(?:-{3,}|\*{3,}|_{3,})$/.test(t) ||
    /^>\s?/.test(t) ||
    Boolean(listMarker(line)) ||
    // 다음 줄이 표 구분 줄이면 이 줄부터 표다.
    (t.includes('|') && isTableSeparator(next))
  );
};

/**
 * 마크다운 → 안전한 HTML.
 * 원문의 HTML은 모두 이스케이프해서 글자로 보여 주고, 링크는 http/https만 허용한다.
 */
export function renderMarkdown(source) {
  const text = String(source ?? '')
    .replace(/\r\n?/g, '\n')
    .replace(/[\u0000\u0001\u0002]/g, '');
  if (!text.trim()) return '<p class="empty">본문이 비어 있습니다.</p>';

  const lines = text.split('\n');
  const out = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];

    if (!line.trim()) {
      i += 1;
      continue;
    }

    // 코드 블록
    if (line.trimStart().startsWith('```')) {
      const lang = line.trim().slice(3).trim();
      const code = [];
      i += 1;
      while (i < lines.length && !lines[i].trimStart().startsWith('```')) {
        code.push(lines[i]);
        i += 1;
      }
      if (i < lines.length) i += 1;
      out.push(
        `<pre class="md-code">${
          lang ? `<small>${esc(lang)}</small>` : ''
        }<code>${esc(code.join('\n'))}</code></pre>`
      );
      continue;
    }

    // 제목 — 화면 구조에 맞춰 h1·h2도 h3부터 시작한다.
    const heading = /^\s{0,3}(#{1,6})\s+(.*)$/.exec(line);
    if (heading) {
      // 화면 구조에 맞춰 #·## 은 h3, 그 아래는 h4~h6 으로 내린다.
      const tag = HEADINGS[Math.min(HEADINGS.length - 1, Math.max(0, heading[1].length - 2))];
      out.push(`<${tag}>${inlineMarkup(heading[2])}</${tag}>`);
      i += 1;
      continue;
    }

    // 구분선
    if (/^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/.test(line)) {
      out.push('<hr>');
      i += 1;
      continue;
    }

    // 인용
    if (/^>\s?/.test(line.trim())) {
      const quote = [];
      while (i < lines.length && /^>\s?/.test(lines[i].trim())) {
        quote.push(lines[i].trim().replace(/^>\s?/, ''));
        i += 1;
      }
      out.push(`<blockquote>${renderMarkdown(quote.join('\n'))}</blockquote>`);
      continue;
    }

    // 표 — 헤더 줄 + 구분 줄이 있어야 표로 본다.
    if (line.includes('|') && isTableSeparator(lines[i + 1])) {
      const head = tableCells(line);
      i += 2;
      const rows = [];
      while (i < lines.length && lines[i].includes('|') && lines[i].trim()) {
        rows.push(tableCells(lines[i]));
        i += 1;
      }
      out.push(`<div class="md-table"><table>
        <thead><tr>${head.map(cell => `<th>${inlineMarkup(cell)}</th>`).join('')}</tr></thead>
        <tbody>${rows
          .map(
            row =>
              `<tr>${head
                .map((_, idx) => `<td>${inlineMarkup(row[idx] ?? '')}</td>`)
                .join('')}</tr>`
          )
          .join('')}</tbody>
      </table></div>`);
      continue;
    }

    // 목록
    if (listMarker(line)) {
      const list = parseList(lines, i);
      out.push(list.html);
      i = list.next;
      continue;
    }

    // 문단 — 빈 줄이나 다른 블록이 나올 때까지 모은다.
    const paragraph = [line.trim()];
    i += 1;
    while (i < lines.length && !startsBlock(lines[i], lines[i + 1])) {
      paragraph.push(lines[i].trim());
      i += 1;
    }
    out.push(`<p>${paragraph.map(inlineMarkup).join('<br>')}</p>`);
  }

  return out.join('\n') || '<p class="empty">본문이 비어 있습니다.</p>';
}

/* ------------------------------------------------------------- 화면 */

const typeCounts = reports =>
  reports.reduce((map, r) => map.set(r.type, (map.get(r.type) || 0) + 1), new Map());

const dateOptions = (dates, selected, latest) =>
  [
    `<option value="all"${selected === 'all' ? ' selected' : ''}>전체 날짜</option>`,
    ...(latest
      ? [
          `<option value="latest"${selected === 'latest' ? ' selected' : ''}>최신 (${esc(
            latest
          )})</option>`,
        ]
      : []),
    ...dates.map(
      d =>
        `<option value="${esc(d)}"${selected === d ? ' selected' : ''}>${esc(d)}</option>`
    ),
  ].join('');

const versionLabel = version =>
  [version.createdAt ? dateText(version.createdAt) : '', `#${version.sequence}`]
    .filter(Boolean)
    .join(' · ');

function versionPicker(report, versions, chosen) {
  if (versions.length < 2) return '';
  const buttons = versions
    .slice()
    .reverse()
    .map(
      v =>
        `<button type="button" data-report-version="${esc(String(v.sequence))}" data-report-key="${esc(
          report.key
        )}" aria-pressed="${
          v.sequence === chosen.sequence ? 'true' : 'false'
        }">${v.sequence === versions.at(-1).sequence ? '최신' : versionLabel(v)}</button>`
    )
    .join('');
  return `<div class="report-versions" role="group" aria-label="수정 이력">
    <small>수정 ${versions.length}회 · 보고 있는 버전</small>
    <div>${buttons}</div>
  </div>`;
}

function metricsHtml(metrics) {
  if (!metrics.length) return '';
  return `<ul class="report-metrics">${metrics
    .map(
      m =>
        `<li><small>${esc(m.label)}</small><b>${esc(m.value)}</b></li>`
    )
    .join('')}</ul>`;
}

function reportCard(report, { open, chosen }) {
  const summary = String(report.summary || '').trim();
  return `<article class="report-card" data-report-key="${esc(report.key)}">
    <div class="report-head">
      <span class="report-badge type-${typeClass(report.type)}">${esc(
        reportTypeLabel(report.type)
      )}</span>
      <div class="report-title">
        <h2>${esc(report.title)}</h2>
        <small>${esc(report.date || '날짜 없음')}${report.slot ? ` · ${esc(report.slot)}` : ''} · ${esc(
          report.author
        )}</small>
      </div>
    </div>
    ${
      summary
        ? `<p class="report-summary">${summary
            .split('\n')
            .map(line => esc(line))
            .join('<br>')}</p>`
        : ''
    }
    ${metricsHtml(report.metrics)}
    <div class="report-foot">
      <small>${esc(agoText(report.createdAt))} 발행${
        report.revisionCount > 1 ? ` · 수정 ${report.revisionCount}회` : ''
      }</small>
      <button type="button" data-report-open="${esc(report.key)}" aria-expanded="${
        open ? 'true' : 'false'
      }">${open ? '전문 접기' : '전문 보기'}</button>
    </div>
    ${
      open
        ? `<div class="report-body">
      ${versionPicker(report, report.versions, chosen)}
      <div class="report-content">${renderMarkdown(chosen.contentMd)}</div>
    </div>`
        : ''
    }
  </article>`;
}

const howTo = () => `<section class="panel">
  <h2>발행된 리포트가 없습니다</h2>
  <p>한문철이 <code>report.published</code> 이벤트를 올리면 이 탭에 유형·핵심 수치·전문이 카드로 쌓입니다.</p>
  <pre>sh scripts/room-poll.sh --append report.published '{"report_date":"2026-12-01","report_type":"insights","slot_time":"17:30","summary":"핵심 3줄 요약","content_md":"## 소제목\\n- 항목","metrics_json":{"방문자":1284},"created_by":"hanmuncheol"}'</pre>
  <p class="key-state">같은 날짜·유형·시각으로 다시 보내면 새 발행이 아니라 그 리포트의 수정본으로 묶이고, 카드 안에서 이전 버전을 골라 볼 수 있습니다.</p>
</section>`;

/**
 * `리포트` 탭.
 *   reports : collectReports(events) 결과
 *   date    : 'all' | 'latest' | 'YYYY-MM-DD'
 *   type    : 'all' | 유형 id
 *   open    : 펼친 카드 key 집합(Set)
 *   versions: { [key]: sequence } — 카드에서 고른 버전
 */
export function renderReportsView({
  reports = [],
  date = 'all',
  type = 'all',
  open = new Set(),
  versions = {},
} = {}) {
  const list = Array.isArray(reports) ? reports : [];
  if (!list.length) return `<section class="reports">${howTo()}</section>`;

  const dates = [...new Set(list.map(r => r.date).filter(Boolean))].sort().reverse();
  const latestDate = dates[0] || '';
  const sameDate = filterReports(list, { date, type: 'all', latest: latestDate });
  const counts = typeCounts(sameDate);
  const visible = filterReports(list, { date, type, latest: latestDate });
  const typeButtons = [
    { id: 'all', label: '전체', count: sameDate.length },
    ...REPORT_TYPES.map(t => ({ id: t.id, label: t.label, count: counts.get(t.id) || 0 })),
  ]
    .map(
      t =>
        `<button type="button" data-report-type="${esc(t.id)}" aria-pressed="${
          type === t.id ? 'true' : 'false'
        }">${esc(t.label)}<span>${t.count}</span></button>`
    )
    .join('');

  return `<section class="reports">
    <div class="report-toolbar">
      <label class="report-date" for="report-date">날짜
        <select id="report-date">${dateOptions(dates, date, latestDate)}</select>
      </label>
      <div class="report-types" role="group" aria-label="리포트 유형">${typeButtons}</div>
    </div>
    <p class="report-count">${visible.length}건${
      list.length !== visible.length ? ` · 전체 ${list.length}건` : ''
    }${latestDate ? ` · 최근 발행 ${esc(latestDate)}` : ''}</p>
    ${
      visible.length
        ? `<div class="report-list">${visible
            .map(report => {
              const chosen =
                report.versions.find(v => v.sequence === versions[report.key]) ||
                report.versions.at(-1);
              return reportCard(report, { open: open.has(report.key), chosen });
            })
            .join('')}</div>`
        : `<div class="panel report-empty">
      <p class="empty">이 조건에 맞는 리포트가 없습니다.</p>
      <button type="button" data-report-reset="1">필터 지우기</button>
    </div>`
    }
  </section>`;
}
