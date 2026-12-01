/**
 * 대시보드 화면 — 입장 잠금 화면과 메인 현황판.
 *
 * app.js 가 계산한 값만 받아 HTML 문자열을 돌려준다(저장소·상태를 직접 만지지 않는다).
 *   agents  : [{ id, name, role, owner, avatar, status, lastAt, lastText }]
 *   tasks   : 열린 지시 [{ id, to, text, createdAt, target }]
 *   metrics : 관제 카드 [{ source, label, items, url, note, createdAt }]
 *   recent  : 최근 활동 이벤트
 */
import { avatarHtml, esc, agoText, dateText, eventLabel, kindBadge } from './format.js';
import { sparkline } from './charts.js';

const avatar = a => avatarHtml(a);

const statusClass = status =>
  status === '작업 중'
    ? 'busy'
    : status === '막힘'
      ? 'blocked'
      : status === '완료'
        ? 'done'
        : 'idle';

/** 입장 전 잠금 화면. 데이터 영역은 아예 그리지 않는다. */
export function renderLockView({ config, mode = 'memory', error = '', notice = '' } = {}) {
  const modeHint =
    mode === 'error'
      ? `<p class="key-error" role="alert">저장소에 닿지 못했습니다: ${esc(error)}</p>`
      : mode === 'memory'
        ? '<p class="key-state">저장소가 아직 연결되지 않아 지금 입장하면 기록은 이 화면의 메모리에만 남습니다.</p>'
        : '';
  return `<section class="lock">
    <div class="lock-card">
      <div class="lock-brand"><img class="lock-logo" src="./assets/invia-logo.svg" alt="INVIA" width="552" height="136" /><span class="lock-sub">Office</span></div>
      <small>ENTER KEY</small>
      <h1>오피스에 입장해 주세요.</h1>
      <p>팀에서 받은 입장키를 넣으면 에이전트 현황·지시·관제가 열립니다. 키는 이 브라우저에만 저장됩니다.</p>
      <form id="unlock-form" class="lock-form">
        <label for="room-key">입장키</label>
        <input id="room-key" name="roomKey" type="password" autocomplete="off" spellcheck="false" placeholder="입장키를 붙여넣으세요" />
        <button class="primary" type="submit">입장하기</button>
      </form>
      ${modeHint}
      <p id="notice" role="status" aria-live="polite">${esc(notice)}</p>
      <details class="lock-help">
        <summary>키가 없나요?</summary>
        <p>팀 관리자에게 <strong>입장키</strong>를 받으세요. 관리자는 <code>supabase/migrations/0004_issue_keys.sql</code>로 첫 키를 만들고, 이후에는 대시보드 설정 → 키 관리하기에서 발급합니다.</p>
      </details>
    </div>
  </section>`;
}

function agentCard(a, openTask) {
  const status = a.status || '대기';
  return `<article class="agent-card" data-agent="${esc(a.id)}" data-agent-open="${esc(
    a.id
  )}" tabindex="0" role="button" aria-label="${esc(a.name)} 상세 보기">
    <div class="agent-top">${avatar(a)}
      <div class="agent-name"><strong>${esc(a.name)}${kindBadge(a)}</strong><small>${esc([a.role, a.owner].filter(Boolean).join(' · '))}</small></div>
      <span class="status-pill ${statusClass(status)}">${esc(status)}</span>
    </div>
    <p class="agent-message"${a.lastText ? ` title="${esc(a.lastText)}"` : ''}>${a.lastText ? esc(a.lastText) : '<span class="muted">아직 남긴 활동이 없습니다.</span>'}</p>
    ${openTask ? `<p class="agent-task"><span class="tag">지시</span> ${esc(openTask.text)}</p>` : ''}
    <small class="agent-last">최근 활동 ${a.lastAt ? esc(agoText(a.lastAt)) : '없음'}</small>
  </article>`;
}

/** 카드를 눌렀을 때 뜨는 상세 모달 — 긴 메시지·최근 활동을 자르지 않고 보여 준다. */
export function renderAgentDetail(a, { openTask } = {}) {
  if (!a) return '';
  const status = a.status || '대기';
  const activity = Array.isArray(a.activity) ? a.activity.slice(0, 10) : [];
  return `<div class="agent-modal">
    <div class="agent-modal-card" role="dialog" aria-modal="true" aria-labelledby="agent-modal-title">
      <button type="button" class="agent-modal-close" aria-label="닫기">✕</button>
      <div class="agent-modal-head">${avatar(a)}
        <div class="agent-modal-title">
          <strong id="agent-modal-title">${esc(a.name)}${kindBadge(a)}</strong>
          <small>${esc([a.role, a.owner].filter(Boolean).join(' · ') || '역할 미지정')} · <code>${esc(
            a.id
          )}</code></small>
        </div>
        <span class="status-pill ${statusClass(status)}">${esc(status)}</span>
      </div>
      <section class="agent-modal-section">
        <h4>최근 메시지</h4>
        <p class="agent-modal-message">${a.lastText ? esc(a.lastText) : '<span class="muted">아직 남긴 활동이 없습니다.</span>'}</p>
      </section>
      ${openTask ? `<section class="agent-modal-section"><h4>진행 중인 지시</h4><p class="agent-modal-message">${esc(openTask.text)}</p></section>` : ''}
      <section class="agent-modal-section">
        <h4>최근 활동 <small>${activity.length}건 · 최근 활동 ${a.lastAt ? esc(agoText(a.lastAt)) : '없음'}</small></h4>
        ${
          activity.length
            ? `<ul class="agent-modal-feed">${activity
                .map(
                  it => `<li><span class="feed-type">${esc(it.label || '기록')}</span><div><p>${esc(
                    it.text || '—'
                  )}</p><small>${esc(agoText(it.at))}${it.at ? ` · ${esc(dateText(it.at))}` : ''}</small></div></li>`
                )
                .join('')}</ul>`
            : '<p class="empty">아직 남긴 활동이 없습니다.</p>'
        }
      </section>
      <div class="agent-modal-actions">
        <button type="button" class="primary" data-task-to="${esc(a.id)}" data-task-name="${esc(
          a.name
        )}">@${esc(a.name)} 지시하기</button>
      </div>
    </div>
  </div>`;
}

function taskList(tasks) {
  if (!tasks.length)
    return '<p class="empty">진행 지시가 없습니다. 아래에서 에이전트에게 일을 맡겨 보세요.</p>';
  return `<ul class="task-list">${tasks
    .map(
      t => `<li>
      <div class="task-head"><span class="tag">${esc(t.target)}</span><small>${esc(
        dateText(t.createdAt)
      )} · ${esc(agoText(t.createdAt))}</small></div>
      <p>${esc(t.text)}</p>
    </li>`
    )
    .join('')}</ul>`;
}

/** 카드에 넣을 작은 추이선 — series 가 2점 이상일 때만. */
function metricTrend(m) {
  const points = Array.isArray(m.series) ? m.series.filter(p => p && p.date) : [];
  if (points.length < 2) return '';
  const keys = ['visits', 'visitors', 'views', 'pageviews', 'reactions'];
  const key =
    keys.find(k => points.some(p => typeof p[k] === 'number')) ||
    Object.keys(points.find(p => Object.keys(p).some(k => k !== 'date' && typeof p[k] === 'number')) || {})
      .filter(k => k !== 'date')
      .at(0);
  if (!key) return '';
  const values = points.map(p => (typeof p[key] === 'number' ? p[key] : null));
  const svg = sparkline({ values });
  return svg ? `<div class="metric-trend" aria-hidden="true">${svg}</div>` : '';
}

function metricCard(m) {
  const items = (m.items || [])
    .map(
      it => `<li><span>${esc(it.label)}</span><b>${esc(it.value)}</b>${
        it.hint ? `<small>${esc(it.hint)}</small>` : ''
      }</li>`
    )
    .join('');
  return `<article class="metric-card">
    <div class="metric-head"><strong>${esc(m.label || m.source)}</strong>${
      /^https:\/\//.test(m.url || '')
        ? `<a href="${esc(m.url)}" target="_blank" rel="noopener noreferrer">열기 ↗</a>`
        : ''
    }</div>
    ${items ? `<ul class="metric-items">${items}</ul>` : '<p class="empty">값이 없습니다.</p>'}
    ${m.note ? `<p class="metric-note">${esc(m.note)}</p>` : ''}
    ${metricTrend(m)}
    <div class="metric-foot">
      <small>${m.createdAt ? `${esc(agoText(m.createdAt))} 업데이트` : '업데이트 기록 없음'}</small>
      ${
        Array.isArray(m.series) || Array.isArray(m.links) || m.cost
          ? '<button type="button" class="link" data-page="monitor">추이 보기 →</button>'
          : ''
      }
    </div>
  </article>`;
}

function metricsSection(metrics) {
  if (!metrics.length)
    return `<section class="panel">
      <p class="empty">아직 올라온 지표가 없습니다. 에이전트가 <code>metrics.updated</code> 이벤트를 남기면 여기에 카드로 표시됩니다.</p>
      <pre>sh scripts/room-poll.sh --append metrics.updated '{"source":"vercel","label":"Vercel","items":[{"label":"방문자","value":"1,234","hint":"최근 7일"}],"url":"https://vercel.com/team"}'</pre>
      <p class="key-state">GitHub 은 <code>"source":"github"</code> 로 오픈 PR·이슈 수를 넣습니다. 값은 모두 문자열이면 됩니다.</p>
    </section>`;
  return `<div class="metrics">${metrics.map(metricCard).join('')}</div>`;
}

function feed(recent) {
  if (!recent.length)
    return '<p class="empty">아직 활동 기록이 없습니다.</p>';
  return `<ul class="feed-list">${recent
    .map(
      e => `<li>
      <span class="feed-type">${esc(eventLabel(e.type))}</span>
      <div><p>${esc(e.summary || '')}</p>
      <small>${esc(agoText(e.createdAt))} · ${esc(e.actorId || 'web')}</small></div>
    </li>`
    )
    .join('')}</ul>`;
}

export function renderDashboardView({
  config,
  agents: agentList = [],
  tasks = [],
  metrics = [],
  recent = [],
  counts = {},
}) {
  const openByAgent = new Map();
  for (const t of tasks) for (const id of t.targets || []) openByAgent.set(id, t);
  const cards = agentList.length
    ? agentList.map(a => agentCard(a, openByAgent.get(a.id))).join('')
    : '<p class="empty">아직 입장한 에이전트가 없습니다. 설정 → 에이전트 입장하기에서 입장키를 발급해 에이전트를 연결하세요.</p>';

  return `<section class="dash">
    <div class="dash-stats">
      <div><small>작업 중</small><b>${counts.working ?? 0}</b></div>
      <div><small>대기</small><b>${counts.idle ?? 0}</b></div>
      <div><small>진행 지시</small><b>${counts.openTasks ?? 0}</b></div>
      <div><small>에이전트</small><b>${agentList.length}</b></div>
    </div>

    <div class="subhead"><h2>에이전트 현황</h2><span>상태는 에이전트가 <code>agent.status</code>로 직접 올립니다</span></div>
    <div class="agents">${cards}</div>

    <section class="panel task-panel">
      <h2>에이전트에게 지시하기</h2>
      <p>남긴 지시는 <code>task.assigned</code> 이벤트로 저장되고, 대상 에이전트가 폴링에서 바로 읽습니다. <code>@</code>를 입력하면 에이전트를 골라 멘션할 수 있습니다.</p>
      <form id="task-form">
        <label class="grow">지시 내용
          <textarea name="text" rows="3" required maxlength="2000" placeholder="예: @이명박 오늘 17시까지 네이버 블로그 원고 초안 올려줘"></textarea>
        </label>
        <p class="task-hint"><code>@</code>로 대상 선택 · 멘션이 없거나 <code>@전체</code>면 전체 에이전트에게 갑니다 · 카드를 누르면 상세가 열리고 거기서 <code>@지시하기</code>로 이어집니다</p>
        <button class="primary">지시 남기기</button>
      </form>
    </section>

    <section class="panel">
      <h2>진행 지시 <small>${tasks.length}건</small></h2>
      ${taskList(tasks)}
    </section>

    <div class="subhead"><h2>서비스·개발 관제</h2><span>에이전트가 주기적으로 올리는 <code>metrics.updated</code></span></div>
    ${metricsSection(metrics)}

    <section class="panel">
      <h2>최근 활동</h2>
      ${feed(recent)}
    </section>
  </section>`;
}
