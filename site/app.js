import { agentGuideText, renderConnectionSettings } from './connection-settings.js';
import { renderAgentDetail, renderDashboardView, renderLockView } from './dashboard.js';
import { renderMonitorView } from './monitor.js';
import { collectReports, renderReportsView, reportAuthor, reportTypeLabel } from './reports.js';
import { avatarHtml, dateText, esc, eventLabel, kindBadge } from './format.js';
import { roomConfig as config } from './room-config.js';
import {
  clearRoomKey,
  createStore,
  publicConfig,
  readRoomKey,
  saveRoomKey,
} from './store.js';
import { readTactiqInput } from './transcript.js';

// 설치형 웹앱(PWA): 홈 화면에 추가하면 주소창 없이 앱처럼 열린다.
// sw.js 는 Network-First 라 배포 뒤 한 번 새로 고치면 최신 화면이 뜨고,
// 네트워크가 끊겼을 때만 마지막으로 받아 둔 화면을 보여 준다.
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => {
      // 등록이 실패해도 대시보드는 그대로 동작한다.
    });
  });
}

const app = document.querySelector('#app');
// 아바타 이미지가 깨지면 종류 기본 아이콘 → 그래도 안 되면 글자 배지로 내려간다.
// 에러 이벤트가 버블되지 않아도 잡도록 캡처 단계에 건다.
app.addEventListener(
  'error',
  event => {
    const img = event.target;
    if (!img || img.tagName !== 'IMG') return;
    const retry = img.dataset?.avatarFallback;
    if (retry && img.getAttribute('src') !== retry) {
      img.setAttribute('src', retry);
      return;
    }
    const fallback = img.nextElementSibling;
    if (!fallback?.classList?.contains('avatar-fallback')) return;
    img.style.display = 'none';
    fallback.style.display = 'grid';
  },
  true
);
// Supabase 설정(site/supabase-config.js)이 있으면 서버 저장, 없으면 메모리 저장.
const store = await createStore();
document.title = config.name;

/** 대시보드 이벤트(지시·상태·지표)의 meetingId. 회의 목록과 섞이지 않게 따로 둔다. */
const DASH = 'dashboard';
const AGENT_NAMES = () => new Map(agents().map(a => [a.id, a.name]));

let state = { mode: 'memory', user: null },
  events = [],
  selected = '',
  page = 'dash',
  navOpen = false,
  detailAgent = '',
  monitorRange = 30,
  recordTab = 'raw',
  // 리포트 탭: 날짜·유형 필터, 펼친 카드, 카드별로 고른 수정 버전.
  reportDate = 'all',
  reportType = 'all',
  openReports = new Set(),
  reportVersions = {},
  sourceId = '',
  agentId = (config.agents || [])[0]?.id || '',
  busy = false,
  notice = '';

// 설정 화면 상태.
//  · 에이전트 키 발급과 키 관리는 모두 관리키(마스터키)로 연다.
//  · 관리키는 저장하지 않고 이 화면 메모리에만 둔다(닫으면 지워짐).
let agentOpen = false,
  manageOpen = false,
  adminKey = '',
  keyRows = null,
  keyError = '',
  issuedKey = null,
  keyBusy = false,
  masterChecking = false,
  autoNote = '',
  autoCheckedKey = '',
  // 키 발급 폼에서 고른 에이전트 종류(피클·Cue·Muse·부이·키링·Manus·Claude·GPT·Gemini·Grok·Perplexity·봇).
  issueKind = 'pickle';

const keyUi = () => ({
  agentOpen,
  manageOpen,
  joined: Boolean(readRoomKey()),
  masterVerified: Boolean(adminKey),
  checking: masterChecking,
  autoNote,
  keys: keyRows,
  panelError: keyError,
  issued: issuedKey,
  busy: keyBusy,
  endpoint: publicConfig() || {},
  roomUrl: globalThis.location?.href || '',
  agentKindChoice: issueKind,
});

const id = () => crypto.randomUUID();
const allType = type => events.filter(e => e.type === type);
const byType = type => events.filter(e => e.meetingId === selected && e.type === type);
const meetings = () => allType('meeting.created');
const current = () => meetings().find(e => e.meetingId === selected);

/** 좌석: 공개 설정의 기본 피클 + agent.added / agent.removed 이벤트. */
function agents() {
  const map = new Map(
    (config.agents || []).filter(a => a?.id).map(a => [a.id, { ...a }])
  );
  for (const e of events) {
    if (e.type === 'agent.added' && e.payload?.id) {
      // 좌석에 아바타를 지정해 두었으면 그 팀의 얼굴을 우선한다(이벤트는 이름·역할·종류만 갱신).
      const listed = map.get(e.payload.id);
      map.set(
        e.payload.id,
        listed?.avatar ? { ...e.payload, avatar: listed.avatar } : e.payload
      );
    }
    if (e.type === 'agent.removed' && e.payload?.id) map.delete(e.payload.id);
  }
  return [...map.values()];
}
const agent = target =>
  agents().find(a => a.id === target) || {
    id: target,
    name: target,
    role: '',
    owner: '',
    avatar: '',
  };
const UUIDISH = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** 화면에 쓸 이름. 좌석에 없는 UUID 는 '알 수 없는 에이전트'로 줄인다. */
const nameOf = target => {
  const found = agents().find(a => a.id === target);
  if (found) return found.name;
  return UUIDISH.test(String(target || '')) ? '알 수 없는 에이전트' : String(target ?? '');
};
const avatar = a => avatarHtml(a);
const options = (items, value, label) =>
  items
    .map(x => `<option value="${esc(value(x))}">${esc(label(x))}</option>`)
    .join('');

// 연결 모드에 맞춰 헤더·설정 화면의 안내 문구를 바꾼다.
const connectionLabel = () =>
  state.mode === 'supabase'
    ? 'Supabase 연결됨 · 팀과 기록을 함께 봅니다'
    : state.mode === 'error'
      ? 'Supabase 연결 오류 · 설정에서 상태를 확인하세요'
      : '저장소 미연결 · 새로고침하면 입력 내용이 사라져요';

const status = message => {
  notice = String(message || '');
  const n = document.querySelector('#notice');
  if (n) n.textContent = notice;
};

/** 이벤트 → 대시보드에 한 줄로 보여 줄 내용 */
function summarizeEvent(e) {
  const p = e.payload || {};
  const cut = x => {
    const s = String(x ?? '').replace(/\s+/g, ' ').trim();
    return s.length > 90 ? `${s.slice(0, 90)}…` : s;
  };
  switch (e.type) {
    case 'agent.added':
      return `${p.name || p.id} 입장`;
    case 'agent.removed':
      return `${p.name || nameOf(p.id)} 나감`;
    case 'agent.status':
      return `${nameOf(p.agentId)} → ${p.status}${p.message ? ` · ${p.message}` : ''}`;
    case 'agent.message':
      return `${nameOf(p.agentId)}: ${p.text || ''}`;
    case 'task.assigned':
      return `${p.to === 'all' ? '전체' : nameOf(p.to)} 지시: ${p.text || ''}`;
    case 'task.completed':
      return `${nameOf(p.agentId)} 완료: ${p.summary || p.taskId || ''}`;
    case 'metrics.updated':
      return `${p.label || p.source || '지표'} 업데이트`;
    case 'report.published': {
      const meta = [
        reportTypeLabel(p.report_type),
        p.report_date || String(e.createdAt || '').slice(0, 10),
        p.slot_time,
      ]
        .filter(Boolean)
        .join(' · ');
      const who = reportAuthor(p.created_by, e.actorId);
      return `${who} 리포트: ${meta}${p.title ? ` — ${p.title}` : ''}`;
    }
    case 'meeting.created':
      return `회의: ${p.title || ''}`;
    case 'source.added':
      return `원문: ${p.label || '원문'}`;
    case 'summary.added':
      return `${nameOf(p.agentId)} 요약`;
    case 'review.added':
      return `검토: ${p.status || ''}`;
    case 'outcome.added':
      return `${p.kind || '기록'}: ${p.text || ''}`;
    default:
      return e.type;
  }
  // eslint-disable-next-line no-unreachable
}

/** 피클 카드에 쓸 상태·최근 활동·최근 메시지 */
function agentCards() {
  const order = new Map((config.agents || []).map((a, i) => [a.id, i]));
  return agents()
    .map(a => {
      const own = events.filter(
        e =>
          e.payload?.agentId === a.id ||
          e.actorId === a.id ||
          (e.type === 'agent.added' && e.payload?.id === a.id)
      );
      // 입장(agent.added) 자체는 '활동'으로 세지 않는다. 상태·지시·완료만 최근 활동이 된다.
      const activity = own.filter(e => e.type !== 'agent.added' && e.type !== 'agent.removed');
      const last = activity.at(-1);
      const statusEvent = own.filter(e => e.type === 'agent.status').at(-1);
      const message = own
        .filter(e => ['agent.message', 'agent.status', 'task.completed', 'task.assigned'].includes(e.type))
        .filter(e => e.payload?.message || e.payload?.summary || e.payload?.text)
        .at(-1);
      const text = message
        ? message.payload.message ||
          message.payload.summary ||
          (message.type === 'task.assigned'
            ? `지시 받음: ${message.payload.text}`
            : message.payload.text) ||
          ''
        : '';
      const details = events
        .filter(
          e =>
            own.includes(e) ||
            (e.type === 'task.assigned' &&
              (e.payload?.to === a.id || e.payload?.to === 'all'))
        )
        .filter(e => e.payload?.message || e.payload?.summary || e.payload?.text || e.payload?.note)
        .slice(-10)
        .reverse()
        .map(e => ({
          label: eventLabel(e.type),
          text: String(
            e.payload?.message || e.payload?.summary || e.payload?.text || e.payload?.note || ''
          ).trim(),
          at: e.createdAt,
        }));
      return {
        ...a,
        role: a.role || '',
        owner: a.owner && a.owner !== a.name ? a.owner : '',
        status: statusEvent?.payload?.status || '대기',
        lastAt: last?.createdAt || '',
        lastText: String(text || '').replace(/\s+/g, ' ').trim(),
        activity: details,
      };
    })
    .sort((a, b) => (order.get(a.id) ?? 99) - (order.get(b.id) ?? 99));
}

/** 열린 지시: task.assigned 중 같은 id 의 task.completed 가 없는 것.
 *  여러 피클에게 한 번에 보낸 지시는 피클별 이벤트(group 공유)로 저장되므로
 *  화면에서는 하나로 묶어 대상 이름을 반점으로 잇는다. */
function openTasks() {
  const done = new Set(
    allType('task.completed').map(e => e.payload?.taskId).filter(Boolean)
  );
  const order = [];
  const groups = new Map();
  for (const e of allType('task.assigned')) {
    const p = e.payload || {};
    if (!p.id || done.has(p.id)) continue;
    const key = p.group || p.id;
    const to = p.to || 'all';
    const label = to === 'all' ? '전체' : nameOf(to);
    const open = groups.get(key);
    if (open) {
      if (to !== 'all' && !open.targets.includes(to)) open.targets.push(to);
      if (!open.labels.includes(label)) open.labels.push(label);
      continue;
    }
    const item = {
      id: p.id,
      to,
      targets: to === 'all' ? [] : [to],
      labels: [label],
      text: String(p.text || ''),
      createdAt: e.createdAt,
    };
    groups.set(key, item);
    order.push(item);
  }
  return order.slice(-8).reverse().map(item => ({
    id: item.id,
    to: item.to,
    targets: item.targets,
    target: item.labels.join(', '),
    text: item.text,
    createdAt: item.createdAt,
  }));
}

/** 관제 카드: source 별 가장 최근 metrics.updated */
function metricCards() {
  const latest = new Map();
  for (const e of allType('metrics.updated')) {
    const source = String(e.payload?.source || '기타');
    latest.set(source, e);
  }
  const order = (config.metricSources || []).map(s => s.id);
  const labels = new Map((config.metricSources || []).map(s => [s.id, s.label]));
  return [...latest.entries()]
    .sort((a, b) => {
      const ai = order.indexOf(a[0]);
      const bi = order.indexOf(b[0]);
      return (ai < 0 ? 99 : ai) - (bi < 0 ? 99 : bi);
    })
    .map(([source, e]) => ({
      source,
      label: e.payload?.label || labels.get(source) || source,
      items: Array.isArray(e.payload?.items) ? e.payload.items : [],
      url: e.payload?.url || '',
      note: e.payload?.note || '',
      series: Array.isArray(e.payload?.series) ? e.payload.series : [],
      links: Array.isArray(e.payload?.links) ? e.payload.links : [],
      cost: e.payload?.cost || null,
      createdAt: e.createdAt,
    }));
}

/* ---------------------------------------------------------------- 회의실 */

function meetUrl(value) {
  try {
    const u = new URL(value);
    return u.protocol === 'https:' &&
      u.hostname === 'meet.google.com' &&
      !u.port &&
      !u.username &&
      !u.password &&
      /^\/(?:[a-z]{3}-[a-z]{4}-[a-z]{3}|lookup\/[\w.-]+)\/?$/i.test(u.pathname)
      ? u.href
      : '';
  } catch {
    return '';
  }
}

async function refresh() {
  events = await store.listEvents();
  if (!meetings().some(e => e.meetingId === selected))
    selected = meetings().at(-1)?.meetingId || '';
  if (!byType('source.added').some(e => e.payload.id === sourceId))
    sourceId = byType('source.added').at(-1)?.payload.id || '';
}

async function save(type, payload, meetingId = selected, eventId = id()) {
  if (busy) return false;
  busy = true;
  document
    .querySelectorAll('button[type=submit]')
    .forEach(b => (b.disabled = true));
  status('추가 중…');
  try {
    await store.appendEvent({ id: eventId, meetingId, type, payload });
    await refresh();
    render();
    status('저장했습니다.');
    return true;
  } catch (e) {
    status(`저장하지 못했습니다: ${e.message || e} `);
    const retry = document.createElement('button');
    retry.type = 'button';
    retry.textContent = '같은 내용 다시 보내기';
    retry.onclick = () => save(type, payload, meetingId, eventId);
    document.querySelector('#notice')?.append(retry);
    return false;
  } finally {
    busy = false;
    document
      .querySelectorAll('button[type=submit]')
      .forEach(b => (b.disabled = false));
  }
}

/** 키 관리 오류를 화면 문구로 바꿔 준다. */
const MASTER_ONLY =
  '관리키(마스터키)가 아닙니다. 지금 키로는 이 화면을 열 수 없습니다. 관리키를 입력해 주세요.';
const keyErrorText = (err, fallback) => {
  if (err?.status === 403) return MASTER_ONLY;
  if (err?.status === 404) return '이미 없어진 키입니다. 목록을 새로 고쳤습니다.';
  const message = String(err?.message || err || '');
  if (/key not found/i.test(message)) return '이미 없어진 키입니다. 목록을 새로 고쳤습니다.';
  return message && !/^\d{3}$/.test(message)
    ? message.replace(' 실패: ', ' — ')
    : `${fallback} (${message || '알 수 없는 오류'})`;
};

async function openMaster(screen) {
  if (screen === 'agent') {
    agentOpen = true;
    manageOpen = false;
  } else {
    manageOpen = true;
    agentOpen = false;
  }
  keyError = '';
  render();
  // 이미 확인한 관리키를 이 화면 메모리에 들고 있으면 다시 묻지 않는다.
  if (adminKey) return;
  const stored = readRoomKey();
  if (!stored || autoCheckedKey === stored) return;
  autoCheckedKey = stored;
  masterChecking = true;
  render();
  try {
    keyRows = await store.listKeys(stored);
    adminKey = stored;
    autoNote = 'auto';
    status('지금 입장한 키가 관리키여서 다시 입력하지 않고 열었습니다.');
  } catch (err) {
    if (err?.status === 403) {
      keyRows = null;
      autoNote = 'not-master';
    } else {
      keyError = keyErrorText(err, '관리키를 확인하지 못했습니다.');
    }
  } finally {
    masterChecking = false;
    render();
  }
}

/** 관리 패널을 닫고 메모리에 둔 관리키를 지운다. */
function closePanels(message) {
  const had = Boolean(adminKey);
  agentOpen = false;
  manageOpen = false;
  adminKey = '';
  keyRows = null;
  keyError = '';
  issuedKey = null;
  autoNote = '';
  // 저장된 입장키가 관리키일 수 있으니 다음에 열 때 다시 한 번 확인한다.
  autoCheckedKey = '';
  render();
  status(message || (had ? '관리키를 이 화면에서 지웠습니다.' : '화면을 닫았습니다.'));
}

/* ------------------------------------------------------------ 회의실 화면 */

function renderRoomView({ m, seats, outcomes }) {
  const hero = /^\.\/assets\/[\w.-]+$/.test(config.hero || '')
    ? config.hero
    : './assets/room.webp';
  return `<section class="hero">
    <div class="scene" style="background-image: url('${esc(hero)}')" role="img" aria-label="팀 회의실 배경">
    </div>
    <div class="intake">${
      m
        ? `<small>GOOGLE MEET · 현재 회의</small>
    <h2>${esc(m.payload.title)}</h2>
    <p>회의에 참여하고, 끝난 뒤 원문을 가져와 주세요.</p>
    <a class="primary link" href="${esc(meetUrl(m.payload.url))}" target="_blank" rel="noopener noreferrer">Meet 열기 ↗</a>
    <button data-page="records" data-record="raw">원문 가져오기</button>`
        : `<small>GOOGLE MEET</small>
    <h2>팀이 모일 주소를 올려주세요.</h2>
    <p>한 회의실에서 회의와 기록을 이어갑니다.</p>
    <form id="create">
    <label>회의 주소<input name="url" type="url" placeholder="https://meet.google.com/abc-defg-hij" required>
    </label>
    <label>안건<input name="title" maxlength="120" placeholder="예: 다음 스프린트 계획" required>
    </label>
    <button class="primary">회의 등록</button>
    </form>`
    }</div>
    </section>
    <div class="subhead">
    <h2>함께 일하는 에이전트</h2>
    <span>상태는 에이전트가 직접 바꿉니다</span>
    </div>
    <div class="seats">${seats}</div>
    <section class="panel history">
    <h2>팀의 결정과 인사이트</h2>${
      outcomes.length
        ? outcomes
            .slice()
            .reverse()
            .map(
              e =>
                `<article>
    <small>${esc(e.payload.kind)} · ${esc(dateText(e.createdAt))} · 요약 연결</small>
    <p>${esc(e.payload.text)}</p>
    <button data-summary="${esc(e.payload.summaryId)}">연결된 요약 보기</button>
    </article>`
            )
            .join('')
        : '<p class="empty">검토한 요약에서 결정과 인사이트를 기록해 보세요.</p>'
    }</section>`;
}

function renderRawView({ m, raws }) {
  return `<div class="grid">
    <section class="panel">
    <small>TACTIQ · RAW</small>
    <h2>받아쓰기 원문 가져오기</h2>
    <p>Google Meet에서 Tactiq을 직접 실행한 뒤 전사를 TXT로 내보내거나 복사하세요. 이 회의실은 자동으로 녹음하거나 받아쓰지 않습니다. <a href="https://help.tactiq.io/en/articles/9784666-how-to-download-your-tactiq-meeting-transcript" target="_blank" rel="noopener noreferrer">Tactiq 전사 내보내기 안내 ↗</a>
    </p>${
      m
        ? `<form id="raw-form">
    <label>TXT 파일<input type="file" name="file" accept=".txt,text/plain">
    </label>
    <label>또는 전사 원문 붙여넣기<textarea name="text" rows="9" placeholder="발언자와 시간이 있다면 함께 붙여넣으세요."></textarea>
    </label>
    <label>버전 이름 <input name="label" placeholder="예: 회의 종료 후 전사">
    </label>
    <button class="primary">원문 버전 추가</button>
    </form>`
        : '<p class="empty">먼저 회의를 등록하거나 선택해 주세요.</p>'
    }</section>
    <section class="panel">
    <h2>추가한 원문</h2>${
      raws.length
        ? raws
            .slice()
            .reverse()
            .map(
              (e, i) =>
                `<details id="raw-${esc(e.payload.id)}" ${e.payload.id === sourceId || i === 0 ? 'open' : ''}>
    <summary>원문 v${raws.findIndex(x => x.id === e.id) + 1} · ${esc(e.payload.label || '원문')} · ${esc(dateText(e.createdAt))}</summary>
    <pre>${esc(e.payload.text)}</pre>
    </details>`
            )
            .join('')
        : '<p class="empty">아직 추가된 원문이 없습니다.</p>'
    }</section>
    </div>`;
}

function renderSummaryView({
  m,
  raws,
  seats,
  selectedStatus,
  filteredSummaries,
  reviews,
  outcomes,
}) {
  return `<section class="panel">
    <small>MANUAL HANDOFF</small>
    <h2>같은 원문을 역할별로 검토해요.</h2>
    <p>원문 전체와 역할이 담긴 요청을 복사해 외부 에이전트에 직접 전달하고, 실제 답변을 여기에 붙여넣으세요. 자동 실행되지 않습니다.</p>${
      m && raws.length
        ? `<div class="selectors">
    <label>대상 원문<select id="source">${options(
      raws,
      e => e.payload.id,
      e =>
        `원문 v${raws.findIndex(x => x.id === e.id) + 1} · ${e.payload.label || '원문'} · ${dateText(e.createdAt)}`
    )}</select>
    </label>
    <label>에이전트<select id="agent">${options(
      agents(),
      a => a.id,
      a => [a.name, a.role].map(x => String(x || '').trim()).filter(Boolean).join(' · ')
    )}</select>
    </label>
    </div>
    <div class="seats">${seats}</div>
    <div class="actions">
    <button data-action="copy">전체 근거 요청 복사</button>
    <label>진행 상태<select id="agent-status">${['대기', '전달함', '답변 받음', '검토 완료'].map(x => `<option ${x === selectedStatus ? 'selected' : ''}>${x}</option>`).join('')}</select>
    </label>
    <button data-action="status">상태 변경</button>
    </div>
    <form id="summary-form">
    <label>실제 에이전트 답변<textarea name="text" rows="8" required placeholder="에이전트가 응답한 내용을 그대로 붙여넣으세요."></textarea>
    </label>
    <button class="primary">답변 버전 추가</button>
    </form>`
        : '<p class="empty">회의를 선택하고 원문을 먼저 추가해 주세요.</p>'
    }</section>
    <section class="panel history">
    <h2>요약과 검토 기록</h2>${
      filteredSummaries.length
        ? filteredSummaries
            .slice()
            .reverse()
            .map(e => {
              const rs = reviews.filter(r => r.payload.summaryId === e.payload.id);
              const os = outcomes.filter(o => o.payload.summaryId === e.payload.id);
              const src = raws.find(r => r.payload.id === e.payload.sourceId);
              return `<article id="summary-${esc(e.payload.id)}" tabindex="-1">
    <small>${esc(agent(e.payload.agentId).name)} · 답변 v${filteredSummaries.findIndex(x => x.id === e.id) + 1} · ${esc(dateText(e.createdAt))} · 원문: ${esc(src?.payload.label || e.payload.sourceId)}</small>
    <button data-raw="${esc(e.payload.sourceId)}">연결된 원문 전체 보기</button>
    <pre>${esc(e.payload.text)}</pre>${rs.map(r => `<p class="review">검토: ${esc(r.payload.status)} · ${esc(r.payload.note)}</p>`).join('')}${os.map(o => `<p class="review">${esc(o.payload.kind)}: ${esc(o.payload.text)}</p>`).join('')}<form class="review-form" data-id="${esc(e.payload.id)}">
    <label>사람의 검토<select name="status">
    <option>검토 완료</option>
    <option>수정 필요</option>
    <option>보류</option>
    </select>
    </label>
    <label>검토 메모<input name="note" placeholder="근거 확인 내용">
    </label>
    <button>검토 기록</button>
    </form>
    <form class="outcome-form" data-id="${esc(e.payload.id)}">
    <label>기록 종류<select name="kind">
    <option>결정</option>
    <option>인사이트</option>
    </select>
    </label>
    <label>내용<input name="text" required placeholder="팀이 확인한 내용">
    </label>
    <button>연결해 기록</button>
    </form>
    </article>`;
            })
            .join('')
        : '<p class="empty">추가된 에이전트 답변이 없습니다.</p>'
    }</section>`;
}

/* ------------------------------------------------- @멘션 자동완성 */

/** 멘션 후보 — '전체'와 현재 연결된 피클. */
function mentionCandidates() {
  return [
    { id: 'all', name: '전체', role: '모든 에이전트에게' },
    ...agents().map(a => ({ id: a.id, name: a.name || a.id, role: a.role || '' })),
  ];
}

let mentionState = { open: false, start: 0, end: 0, items: [], active: 0 };
const taskField = () => document.querySelector('#task-form [name=text]');

/** 지시 내용 입력칸에서 현재 커서가 속한 @토큰 찾기 */
function mentionContext(field) {
  const caret = field.selectionStart ?? field.value.length;
  const before = field.value.slice(0, caret);
  const m = /(^|[\s\n])@([^\s@]{0,40})$/.exec(before);
  if (!m) return null;
  return { start: caret - m[2].length - 1, end: caret, query: m[2] };
}

function mentionPopup() {
  let pop = document.getElementById('mention-pop');
  if (!pop) {
    pop = document.createElement('div');
    pop.id = 'mention-pop';
    pop.className = 'mention-pop';
    pop.setAttribute('role', 'listbox');
    pop.hidden = true;
    document.body.append(pop);
    // 목록은 mousedown 으로 골라야 입력칸의 포커스와 커서가 유지된다.
    pop.addEventListener('mousedown', event => {
      const item = event.target.closest('[data-mention]');
      if (!item) return;
      event.preventDefault();
      applyMention(Number(item.dataset.mention));
    });
  }
  return pop;
}

function hideMention() {
  mentionState = { ...mentionState, open: false };
  const pop = document.getElementById('mention-pop');
  if (pop) pop.hidden = true;
}

function positionMention() {
  const field = taskField();
  const pop = document.getElementById('mention-pop');
  if (!field || !pop || pop.hidden) return;
  const rect = field.getBoundingClientRect();
  const width = Math.max(180, Math.min(rect.width, window.innerWidth - 16));
  const height = Math.min(pop.offsetHeight || 0, 260);
  const below = window.innerHeight - rect.bottom;
  const top = below < height + 12 && rect.top > height + 12 ? rect.top - height - 6 : rect.bottom + 6;
  pop.style.left = `${Math.round(Math.max(8, Math.min(rect.left, window.innerWidth - width - 8)))}px`;
  pop.style.top = `${Math.round(Math.max(8, top))}px`;
  pop.style.width = `${Math.round(width)}px`;
}

function paintMention() {
  const pop = mentionPopup();
  if (!mentionState.open) {
    pop.hidden = true;
    return;
  }
  pop.innerHTML = mentionState.items
    .map(
      (c, i) =>
        `<button type="button" role="option" aria-selected="${i === mentionState.active}" class="mention-item${i === mentionState.active ? ' active' : ''}" data-mention="${i}"><b>@${esc(c.name)}</b>${c.role ? `<small>${esc(c.role)}</small>` : ''}${c.id && c.id !== 'all' && c.id !== c.name ? `<code>${esc(c.id)}</code>` : ''}</button>`
    )
    .join('');
  pop.hidden = false;
  positionMention();
}

/** 입력칸의 현재 @토큰에 맞춰 목록을 다시 그린다. */
function updateMention() {
  const field = taskField();
  if (!field) return hideMention();
  const ctx = mentionContext(field);
  if (!ctx) return hideMention();
  const query = ctx.query.trim().toLowerCase();
  const items = mentionCandidates().filter(
    c =>
      !query ||
      c.name.toLowerCase().includes(query) ||
      String(c.id).toLowerCase().includes(query)
  );
  if (!items.length) return hideMention();
  const keep = mentionState.open ? mentionState.items[mentionState.active] : null;
  const kept = keep ? items.findIndex(i => i.id === keep.id) : -1;
  mentionState = { open: true, ...ctx, items, active: kept >= 0 ? kept : 0 };
  paintMention();
}

/** 고른 피클을 @이름 으로 넣고 커서를 그 뒤로 옮긴다. */
function applyMention(index) {
  const field = taskField();
  const choice = mentionState.items[index];
  if (!field || !choice) return;
  const insert = `@${choice.name} `;
  const before = field.value.slice(0, mentionState.start);
  const after = field.value.slice(mentionState.end);
  field.value = before + insert + after;
  const caret = before.length + insert.length;
  field.focus();
  field.setSelectionRange(caret, caret);
  hideMention();
}

/** 카드·버튼으로 그 피클을 멘션해 입력칸으로 이동. */
function focusTaskInput(name) {
  const field = taskField();
  if (!field) return;
  const tag = name ? `@${name} ` : '';
  const already = name
    ? new RegExp(`(^|[\\s\\n])@${String(name).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([\\s\\n]|$)`).test(
        field.value
      )
    : true;
  if (tag && !already) field.value = tag + field.value;
  field.focus();
  const caret = tag && field.value.startsWith(tag) ? tag.length : field.value.length;
  field.setSelectionRange(caret, caret);
  document.querySelector('#task-form')?.scrollIntoView({ block: 'center', behavior: 'smooth' });
}

/** 본문의 @멘션을 대상(to)으로 바꾼다. 모르는 멘션은 무시하고,
 *  멘션이 없거나 @전체면 'all' 로 보낸다. */
function resolveTaskTargets(text) {
  const known = mentionCandidates();
  const ids = [];
  let all = false;
  for (const m of String(text).matchAll(/(^|[\s(])@([^\s@,]+)/g)) {
    const token = m[2].toLowerCase();
    const hit = known.find(
      c => c.name.toLowerCase() === token || String(c.id).toLowerCase() === token
    );
    if (!hit) continue;
    if (hit.id === 'all') all = true;
    else if (!ids.includes(hit.id)) ids.push(hit.id);
  }
  if (all || !ids.length) return { to: 'all', ids: [] };
  return { to: ids[0], ids };
}

/* ------------------------------------------------------------------ 렌더 */

function seatsHtml(selectedStatus) {
  return (
    agents()
      .map(a => {
        const last = events
          .filter(e => e.payload?.agentId === a.id && e.type === 'agent.status')
          .at(-1);
        const meta = [a.role, a.owner && a.owner !== a.name ? a.owner : '']
          .map(x => String(x || '').trim())
          .filter(Boolean)
          .join(' · ');
        return `<div class="seat">${avatar(a)}<div><strong>${esc(a.name)}</strong><small>${esc(
          meta
        )}</small><span class="pill">${esc(
          last?.payload.status || selectedStatus || '대기'
        )}</span></div></div>`;
      })
      .join('') ||
    '<p class="empty">아직 입장한 에이전트가 없습니다. 설정 → 에이전트 입장하기에서 에이전트를 연결해 주세요.</p>'
  );
}

function meetingPicker() {
  return `<div class="meeting-picker"><label for="meeting">회의 선택</label><select id="meeting"><option value="">회의를 선택하세요</option>${options(
    meetings(),
    e => e.meetingId,
    e => e.payload.title
  )}</select><button data-action="new">+ 새 회의</button></div>`;
}

function render() {
  document.title = config.name;
  if (mentionState.open) hideMention();

  // 입장 전: 데이터 영역을 그리지 않고 잠금 화면만 보여 준다.
  if (!readRoomKey()) {
    app.innerHTML = renderLockView({
      config,
      mode: state.mode,
      error: state.error || '',
      notice,
    });
    return;
  }

  const m = current(),
    raws = byType('source.added'),
    summaries = byType('summary.added'),
    reviews = byType('review.added'),
    outcomes = byType('outcome.added');
  const selectedStatus =
    byType('agent.status')
      .filter(e => e.payload.agentId === agentId)
      .at(-1)?.payload.status || '대기';
  const filteredSummaries = summaries.filter(
    e => e.payload.sourceId === sourceId && e.payload.agentId === agentId
  );
  const seats = seatsHtml();

  const cards = agentCards();
  const tasks = openTasks();
  const metrics = metricCards();
  const recent = events
    .slice(-12)
    .reverse()
    .map(e => ({ ...e, summary: summarizeEvent(e) }));
  const counts = {
    working: cards.filter(a => a.status === '작업 중').length,
    idle: cards.filter(a => a.status === '대기').length,
    openTasks: tasks.length,
  };

  const navItems = [
    ['dash', '대시보드'],
    ['monitor', '관제'],
    ['reports', '리포트'],
    ['room', '회의실'],
    ['records', '원문·요약'],
    ['settings', '설정'],
  ];
  const showPicker = page === 'room' || page === 'records';

  app.innerHTML = `<header><div class="brand"><img class="brand-logo" src="./assets/invia-logo.svg" alt="INVIA" width="552" height="136" /><span class="brand-sub">Office</span></div><div class="top-right"><span class="conn">${esc(
    connectionLabel()
  )}</span><span class="nav-current">${esc(
    navItems.find(([k]) => k === page)?.[1] || ''
  )}</span><button type="button" class="nav-toggle" data-nav-toggle aria-expanded="${navOpen}" aria-controls="main-nav" aria-label="${navOpen ? '메뉴 닫기' : '메뉴 열기'}"><span aria-hidden="true">☰</span></button></div></header>
 <nav id="main-nav" class="${navOpen ? 'open' : ''}" aria-label="대시보드 메뉴">${navItems
   .map(
     ([k, v]) =>
       `<button data-page="${k}" aria-current="${page === k ? 'page' : 'false'}">${v}</button>`
   )
   .join('')}</nav>
 <main><div class="heading"><div><h1 class="sr-only">${esc(
   config.name
 )}</h1>${page === 'dash' && config.tagline ? `<p class="tagline">${esc(config.tagline)}</p>` : ''}</div>${
   showPicker ? meetingPicker() : ''
 }</div>
 ${page === 'dash' ? renderDashboardView({ config, agents: cards, tasks, metrics, recent, counts }) : ''}
 ${
   detailAgent
     ? renderAgentDetail(
         cards.find(a => a.id === detailAgent),
         { openTask: tasks.find(t => t.targets?.includes(detailAgent)) }
       )
     : ''
 }
 ${
   page === 'monitor'
     ? renderMonitorView({
         config,
         metrics,
         history: allType('metrics.updated'),
         range: monitorRange,
       })
     : ''
 }
 ${
   page === 'reports'
     ? renderReportsView({
         reports: collectReports(allType('report.published')),
         date: reportDate,
         type: reportType,
         open: openReports,
         versions: reportVersions,
       })
     : ''
 }
 ${page === 'room' ? renderRoomView({ m, seats, outcomes }) : ''}
 ${
   page === 'records'
     ? `<div class="record-switch" role="tablist">
     <button role="tab" aria-selected="${recordTab === 'raw'}" data-record="raw">원문 보관함</button>
     <button role="tab" aria-selected="${recordTab === 'summary'}" data-record="summary">에이전트 요약·검토</button>
   </div>
   ${
     recordTab === 'raw'
       ? renderRawView({ m, raws })
       : renderSummaryView({
           m,
           raws,
           seats,
           selectedStatus,
           filteredSummaries,
           reviews,
           outcomes,
         })
   }`
     : ''
 }
 ${page === 'settings' ? `<section class="panel">${renderConnectionSettings(state, keyUi())}</section>` : ''}
 <p id="notice" role="status" aria-live="polite">${esc(notice)}</p></main><footer><span>수동 Tactiq 가져오기 · 사람의 검토</span><span>${esc(
   connectionLabel()
 )}</span></footer>`;

  const meetingSelect = document.querySelector('#meeting');
  if (meetingSelect) meetingSelect.value = selected;
  const sourceSelect = document.querySelector('#source');
  if (sourceSelect) sourceSelect.value = sourceId;
  const agentSelect = document.querySelector('#agent');
  if (agentSelect) agentSelect.value = agentId;
}

/* ---------------------------------------------------------------- 이벤트 */

app.addEventListener('change', e => {
  if (e.target.id === 'meeting') {
    selected = e.target.value;
    sourceId = byType('source.added').at(-1)?.payload.id || '';
    render();
  }
  if (e.target.id === 'source') {
    sourceId = e.target.value;
    render();
  }
  if (e.target.id === 'agent') {
    agentId = e.target.value;
    render();
  }
  if (e.target.id === 'report-date') {
    reportDate = e.target.value || 'all';
    render();
  }
  if (e.target.name === 'agentKind' && e.target.closest('#issue-agent-form')) {
    issueKind = e.target.value || 'pickle';
  }
});

app.addEventListener('input', e => {
  if (e.target.matches?.('#task-form [name=text]')) updateMention();
});

app.addEventListener('keydown', e => {
  const field = e.target;
  if (field?.matches?.('#task-form [name=text]') && mentionState.open) {
    const n = mentionState.items.length;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      mentionState.active = (mentionState.active + (e.key === 'ArrowDown' ? 1 : n - 1)) % n;
      paintMention();
      return;
    }
    if (e.key === 'Enter' || e.key === 'Tab') {
      e.preventDefault();
      applyMention(mentionState.active);
      return;
    }
    if (e.key === 'Escape') {
      e.preventDefault();
      hideMention();
      return;
    }
  }
  if (e.key === 'Escape' && navOpen) {
    navOpen = false;
    render();
    return;
  }
  const card = e.target.closest?.('.agent-card');
  if (card && (e.key === 'Enter' || e.key === ' ')) {
    e.preventDefault();
    detailAgent = card.dataset.agentOpen || '';
    render();
    document.querySelector('.agent-modal-close')?.focus({ preventScroll: true });
    return;
  }
  if (e.key === 'Escape' && detailAgent) {
    detailAgent = '';
    render();
  }
});

// 목록이 입력칸을 따라가도록 스크롤·크기 변경 때 위치를 다시 잡는다.
window.addEventListener('scroll', () => mentionState.open && positionMention(), true);
window.addEventListener('resize', () => mentionState.open && positionMention());

app.addEventListener('click', async e => {
  if (e.target.closest('[data-nav-toggle]')) {
    navOpen = !navOpen;
    render();
    return;
  }
  const raw = e.target.closest('[data-raw]');
  if (raw) {
    sourceId = raw.dataset.raw;
    page = 'records';
    recordTab = 'raw';
    render();
    document.getElementById('raw-' + sourceId)?.scrollIntoView();
    return;
  }
  const sum = e.target.closest('[data-summary]');
  if (sum) {
    const target = byType('summary.added').find(
      x => x.payload.id === sum.dataset.summary
    );
    if (target) {
      sourceId = target.payload.sourceId;
      agentId = target.payload.agentId;
      page = 'records';
      recordTab = 'summary';
      render();
      const summary = document.getElementById('summary-' + target.payload.id);
      summary?.scrollIntoView();
      summary?.focus({ preventScroll: true });
    }
    return;
  }
  const recordBtn = e.target.closest('[data-record]');
  if (recordBtn) {
    recordTab = recordBtn.dataset.record === 'summary' ? 'summary' : 'raw';
    render();
    return;
  }
  const openCard = e.target.closest('[data-agent-open]');
  if (openCard && !e.target.closest('[data-task-to]')) {
    detailAgent = openCard.dataset.agentOpen || '';
    render();
    document.querySelector('.agent-modal-close')?.focus({ preventScroll: true });
    return;
  }
  const closeBtn = e.target.closest('.agent-modal-close');
  const backdrop = e.target.closest('.agent-modal');
  if ((closeBtn || (backdrop && e.target === backdrop)) && detailAgent) {
    detailAgent = '';
    render();
    return;
  }
  const taskTo = e.target.closest('[data-task-to]');
  if (taskTo) {
    const name = taskTo.dataset.taskName || nameOf(taskTo.dataset.taskTo);
    if (detailAgent) {
      detailAgent = '';
      render();
    }
    focusTaskInput(name);
    return;
  }
  const rangeBtn = e.target.closest('[data-range]');
  if (rangeBtn) {
    monitorRange = Number(rangeBtn.dataset.range) === 7 ? 7 : 30;
    render();
    return;
  }
  const reportTypeBtn = e.target.closest('[data-report-type]');
  if (reportTypeBtn) {
    reportType = reportTypeBtn.dataset.reportType || 'all';
    render();
    return;
  }
  const reportOpen = e.target.closest('[data-report-open]');
  if (reportOpen) {
    const key = reportOpen.dataset.reportOpen || '';
    if (openReports.has(key)) openReports.delete(key);
    else openReports.add(key);
    render();
    return;
  }
  const reportVersionBtn = e.target.closest('[data-report-version]');
  if (reportVersionBtn) {
    const key = reportVersionBtn.dataset.reportKey || '';
    const sequence = Number(reportVersionBtn.dataset.reportVersion);
    if (key && Number.isFinite(sequence))
      reportVersions = { ...reportVersions, [key]: sequence };
    openReports.add(key);
    render();
    return;
  }
  if (e.target.closest('[data-report-reset]')) {
    reportDate = 'all';
    reportType = 'all';
    render();
    return;
  }
  const p = e.target.closest('[data-page]');
  if (p) {
    page = p.dataset.page || 'dash';
    navOpen = false;
    if (p.dataset.record) recordTab = p.dataset.record === 'summary' ? 'summary' : 'raw';
    notice = '';
    render();
    return;
  }
  const a = e.target.closest('[data-action]')?.dataset.action;
  if (!a) return;
  if (a === 'open-agent') {
    await openMaster('agent');
    return;
  }
  if (a === 'open-manage') {
    await openMaster('manage');
    return;
  }
  if (a === 'close-agent' || a === 'close-manage') {
    closePanels(
      a === 'close-agent' ? '에이전트 입장 화면을 닫았습니다.' : '키 관리 화면을 닫았습니다.'
    );
    return;
  }
  if (a === 'leave-room') {
    clearRoomKey();
    agentOpen = false;
    manageOpen = false;
    adminKey = '';
    keyRows = null;
    keyError = '';
    issuedKey = null;
    autoNote = '';
    autoCheckedKey = '';
    events = [];
    page = 'dash';
    render();
    status('');
    return;
  }
  if (a === 'dismiss-issued') {
    issuedKey = null;
    render();
    status('발급한 키를 화면에서 지웠습니다. 복사해 둔 곳에서 사용하세요.');
    return;
  }
  if (a === 'copy-issued') {
    if (!issuedKey?.secret) return;
    try {
      await navigator.clipboard.writeText(issuedKey.secret);
      status('방금 발급한 키를 복사했습니다. 지금 안전한 곳(에이전트 .env 등)에 넣어 주세요.');
    } catch {
      status('복사하지 못했습니다. 키를 직접 선택해 복사해 주세요.');
    }
    return;
  }
  if (a === 'copy-issued-guide') {
    if (!issuedKey?.secret) return;
    const text = agentGuideText({
      id: issuedKey.id,
      label: issuedKey.label,
      secret: issuedKey.secret,
      endpoint: publicConfig() || {},
      roomUrl: globalThis.location?.href || '',
      kind: issuedKey.agentKind || 'pickle',
    });
    try {
      await navigator.clipboard.writeText(text);
      status(
        '에이전트 채팅창에 붙여넣을 입장 안내문을 복사했습니다. URL·publishable 키·AGENT_KEY·5분 폴링 방법이 들어 있습니다.'
      );
    } catch {
      status('복사하지 못했습니다. 안내문 미리보기를 열어 직접 복사해 주세요.');
    }
    return;
  }
  if (a === 'copy-agent-guide') {
    const btn = e.target.closest('[data-id]');
    const targetId = btn?.dataset.id || '';
    if (!targetId) return;
    const row = (keyRows || []).find(k => k.kind === 'agent' && k.id === targetId);
    const text = agentGuideText({
      id: targetId,
      label: row?.label || btn?.dataset.label || '',
      secret: '',
      endpoint: publicConfig() || {},
      roomUrl: globalThis.location?.href || '',
    });
    try {
      await navigator.clipboard.writeText(text);
      status(
        `'${targetId}' 연결 안내문을 복사했습니다. 이미 발급된 키 값은 다시 보이지 않으므로, 키가 필요하면 같은 ID로 다시 발급하세요.`
      );
    } catch {
      status('복사하지 못했습니다. 브라우저의 클립보드 권한을 확인하세요.');
    }
    return;
  }
  if (a === 'revoke-key') {
    const btn = e.target.closest('[data-kind]');
    const kind = btn?.dataset.kind === 'agent' ? 'agent' : 'room';
    const target = btn?.dataset.id || '';
    if (!target) return;
    if (!adminKey) {
      keyRows = null;
      autoNote = 'not-master';
      render();
      status('관리키 확인이 만료되었습니다. 관리키를 다시 입력해 주세요.');
      return;
    }
    const ok =
      typeof window.confirm === 'function'
        ? window.confirm(
            `키 '${target}'를 회수할까요? 이 키를 쓰는 쪽은 즉시 인증이 거부됩니다.`
          )
        : true;
    if (!ok) return;
    keyBusy = true;
    keyError = '';
    render();
    try {
      await store.revokeKey({ adminKey, kind, id: target });
      keyRows = await store.listKeys(adminKey);
      let seatNote = '';
      if (kind === 'agent') {
        // 회수한 에이전트는 좌석에서도 빠지게 agent.removed 를 남긴다.
        // 좌석 기록이 실패해도 키 회수 자체는 되돌리지 않는다.
        try {
          await store.appendEvent({
            id: id(),
            meetingId: selected || DASH,
            type: 'agent.removed',
            payload: { id: target },
          });
          await refresh();
        } catch (err) {
          seatNote = ` 좌석 기록(agent.removed)은 남기지 못했습니다: ${err?.message || err}`;
        }
      }
      status(`키 '${target}'를 회수했습니다.${seatNote}`);
    } catch (err) {
      keyError = keyErrorText(err, '키를 회수하지 못했습니다.');
      if (/key not found/i.test(String(err?.message || ''))) {
        try {
          keyRows = await store.listKeys(adminKey);
        } catch {
          /* 목록을 새로 고치지 못하면 나온 목록을 그대로 둔다 */
        }
      }
    } finally {
      keyBusy = false;
      render();
    }
    return;
  }
  if (a === 'new') {
    selected = '';
    page = 'room';
    render();
  }
  if (a === 'status')
    await save(
      'agent.status',
      {
        agentId,
        status: document.querySelector('#agent-status').value,
      },
      selected
    );
  if (a === 'copy') {
    const s = byType('source.added').find(x => x.payload.id === sourceId);
    if (!s) return;
    const ag = agents().find(x => x.id === agentId);
    if (!ag) {
      status(
        '아직 연결된 에이전트가 없습니다. 설정 → 에이전트 입장하기의 안내문으로 에이전트를 연결한 뒤 다시 시도해 주세요.'
      );
      return;
    }
    const prompt = `당신은 ${ag.name}입니다. 역할: ${ag.role}. 아래 회의 원문만 근거로 요약하고 결정, 미결 사항, 담당자와 근거를 구분하세요. 모르는 내용은 추측하지 마세요.\n\n회의: ${current()?.payload.title}\n\n--- 원문 시작 ---\n${s.payload.text}\n--- 원문 끝 ---`;
    try {
      await navigator.clipboard.writeText(prompt);
      status('전체 원문이 포함된 요청을 복사했습니다. 외부 에이전트에 직접 전달하세요.');
    } catch {
      status('복사하지 못했습니다. 브라우저의 클립보드 권한을 확인하세요.');
    }
  }
});

app.addEventListener('submit', async e => {
  e.preventDefault();
  const f = e.target,
    d = new FormData(f);
  try {
    if (f.id === 'unlock-form') {
      const value = String(d.get('roomKey') || '').trim();
      if (!value) {
        status('입장키를 입력해 주세요.');
        return;
      }
      if (!saveRoomKey(value)) {
        status('이 브라우저에 키를 저장하지 못했습니다. 저장 공간과 사생활 보호 모드를 확인하세요.');
        return;
      }
      autoCheckedKey = '';
      state = await store.init();
      try {
        await refresh();
      } catch (err) {
        state = { ...state, mode: 'error', error: err.message || String(err) };
        events = [];
      }
      page = 'dash';
      notice = '';
      render();
      status(
        state.mode === 'supabase'
          ? '대시보드에 입장했습니다. 입장키는 이 브라우저에만 저장했습니다.'
          : '입장키를 저장했지만 Supabase 연결을 확인하지 못했습니다. 설정에서 연결 상태를 확인하세요.'
      );
      return;
    }
    if (f.id === 'master-key-form') {
      const value = String(d.get('masterKey') || '').trim();
      if (!value) {
        status('관리키를 입력해 주세요.');
        return;
      }
      keyBusy = true;
      keyError = '';
      render();
      try {
        keyRows = await store.listKeys(value);
        adminKey = value;
        autoNote = 'manual';
        issuedKey = null;
        status(
          `관리키를 확인했습니다. 에이전트 ${keyRows.filter(k => k.kind === 'agent').length}개, 입장키 ${keyRows.filter(k => k.kind === 'room').length}개.`
        );
      } catch (err) {
        keyRows = null;
        adminKey = '';
        keyError = keyErrorText(err, '관리키를 확인하지 못했습니다.');
      } finally {
        keyBusy = false;
        render();
      }
      return;
    }
    if (f.id === 'issue-agent-form' || f.id === 'issue-key-form') {
      if (!adminKey) {
        keyRows = null;
        autoNote = 'not-master';
        render();
        status('관리키 확인이 만료되었습니다. 관리키를 다시 입력해 주세요.');
        return;
      }
      const kind =
        f.id === 'issue-agent-form'
          ? 'agent'
          : String(d.get('kind')) === 'room'
            ? 'room'
            : 'agent';
      const keyId = String(d.get('id') || '').trim();
      const label = String(d.get('label') || '').trim();
      if (!/^[a-z0-9][a-z0-9._-]{0,63}$/.test(keyId)) {
        status('ID는 영문 소문자·숫자·- _ . 로 1~64자입니다. 예: muse');
        return;
      }
      keyBusy = true;
      keyError = '';
      render();
      try {
        const created = await store.issueKey({ adminKey, kind, id: keyId, label });
        const agentKindValue =
          kind === 'agent' ? String(d.get('agentKind') || issueKind || 'pickle') : '';
        issuedKey = kind === 'agent' ? { ...created, agentKind: agentKindValue } : created;
        keyRows = await store.listKeys(adminKey);
        status(
          `${kind === 'agent' ? '에이전트' : ''} 키 '${created.id}'를 발급했습니다. 이 값은 화면에서 한 번만 보입니다.`
        );
      } catch (err) {
        keyError = keyErrorText(err, '키를 발급하지 못했습니다.');
      } finally {
        keyBusy = false;
        render();
      }
      return;
    }
    if (f.id === 'task-form') {
      const text = String(d.get('text') || '').trim();
      if (!text) {
        status('지시 내용을 입력해 주세요.');
        return;
      }
      const { to, ids } = resolveTaskTargets(text);
      // 여러 피클이면 피클마다 한 건씩 남긴다. 각 피클의 폴링이 to=내 ID 또는 'all'
      // 만 읽어도 모두 받도록, 한 이벤트에 여러 대상을 붙이지 않는다(group 으로 화면에서 묶음).
      if (ids.length > 1) {
        const group = id();
        let ok = true;
        for (const target of ids) {
          ok =
            (await save(
              'task.assigned',
              { id: id(), to: target, group, targets: ids, text },
              DASH
            )) && ok;
          if (!ok) break;
        }
        if (ok) status(`${ids.map(nameOf).join(', ')}에게 같은 지시를 남겼습니다.`);
        return;
      }
      if (await save('task.assigned', { id: id(), to, text }, DASH))
        status(
          to === 'all'
            ? '전체 에이전트에게 지시를 남겼습니다.'
            : `${nameOf(to)}에게 지시를 남겼습니다.`
        );
      return;
    }
    if (f.id === 'create') {
      const url = meetUrl(d.get('url'));
      if (!url) {
        status('올바른 Google Meet https 주소를 입력해 주세요.');
        return;
      }
      if (!String(d.get('title')).trim()) {
        status('회의 안건을 입력해 주세요.');
        return;
      }
      const meetingId = id();
      selected = meetingId;
      if (
        !(await save(
          'meeting.created',
          { title: String(d.get('title')).trim(), url },
          meetingId
        ))
      )
        selected = '';
    } else if (f.id === 'raw-form') {
      const file = d.get('file');
      const input = await readTactiqInput({
        file: file?.size ? file : null,
        text: String(d.get('text')),
        label: String(d.get('label')),
      });
      if (byType('source.added').some(e => e.payload.text === input.text)) {
        status('같은 내용의 원문이 이미 있습니다.');
        return;
      }
      await save('source.added', { id: id(), ...input });
    } else if (f.id === 'summary-form') {
      if (!String(d.get('text')).trim()) {
        status('에이전트 답변을 입력해 주세요.');
        return;
      }
      await save('summary.added', {
        id: id(),
        sourceId,
        agentId,
        text: String(d.get('text')),
      });
    } else if (f.classList.contains('review-form')) {
      await save('review.added', {
        summaryId: f.dataset.id,
        status: d.get('status'),
        note: d.get('note'),
      });
    } else if (f.classList.contains('outcome-form')) {
      if (!String(d.get('text')).trim()) {
        status('결정 또는 인사이트 내용을 입력해 주세요.');
        return;
      }
      await save('outcome.added', {
        summaryId: f.dataset.id,
        kind: d.get('kind'),
        text: d.get('text'),
      });
    }
  } catch (err) {
    status(`처리하지 못했습니다: ${err.message || err}`);
  }
});

try {
  state = await store.init();
  if (readRoomKey()) {
    try {
      await refresh();
    } catch (e) {
      // 서버가 잠시 닿지 않아도 입장·설정 화면은 열어 둔다.
      state = { ...state, mode: 'error', error: e.message || String(e) };
      events = [];
    }
  }
  render();
  if (state.mode === 'error' && readRoomKey()) status(state.error);
} catch (e) {
  app.innerHTML =
    '<main><section class="panel"><h1>대시보드를 열지 못했습니다.</h1><p id="notice" role="alert"></p></section></main>';
  status(e.message || String(e));
}

// 배경 탭에서 돌아왔을 때 최근 활동 시각을 새로 그린다(네트워크는 쓰지 않는다).
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && readRoomKey()) render();
});
