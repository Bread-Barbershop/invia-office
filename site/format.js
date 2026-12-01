/** 화면 전체가 같이 쓰는 작은 서식 도우미. */

export const esc = x =>
  String(x ?? '').replace(
    /[&<>"'\r]/g,
    c =>
      ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;',
        '\r': '&#13;',
      })[c]
  );

/** 절대 시각: 12. 01. 11:32 */
export function dateText(x) {
  const t = Date.parse(x);
  if (!Number.isFinite(t)) return '';
  const d = new Date(t);
  const p = n => String(n).padStart(2, '0');
  return `${p(d.getMonth() + 1)}. ${p(d.getDate())}. ${p(d.getHours())}:${p(d.getMinutes())}`;
}

/** 상대 시각: 방금 / 12분 전 / 3시간 전 / 2일 전 */
export function agoText(x) {
  const t = Date.parse(x);
  if (!Number.isFinite(t)) return '';
  const s = Math.max(0, (Date.now() - t) / 1000);
  if (s < 60) return '방금';
  if (s < 3600) return `${Math.floor(s / 60)}분 전`;
  if (s < 86400) return `${Math.floor(s / 3600)}시간 전`;
  if (s < 86400 * 30) return `${Math.floor(s / 86400)}일 전`;
  return dateText(x);
}

/** 이벤트 타입 → 화면에 쓰는 짧은 이름 */
export const EVENT_LABELS = {
  'meeting.created': '회의 등록',
  'agent.added': '에이전트 입장',
  'agent.removed': '에이전트 나감',
  'agent.status': '상태 변경',
  'agent.message': '메시지',
  'task.assigned': '지시',
  'task.completed': '완료',
  'metrics.updated': '지표',
  'report.published': '리포트',
  'source.added': '원문 추가',
  'summary.added': '요약 추가',
  'review.added': '검토',
  'outcome.added': '결정',
};

export const eventLabel = type => EVENT_LABELS[type] || String(type || '');

/* ---------------------------------------------------------------- 아바타 */

/** 피클 종류. `agent.added` payload 의 kind(또는 agentType/type)로 구분한다. */
export const AGENT_KINDS = [
  // 실행형 AI 비서
  { id: 'pickle', label: '피클' },
  { id: 'cue', label: 'Cue' },
  { id: 'muse', label: 'Muse' },
  { id: 'vooy', label: '부이' },
  { id: 'keyring', label: '키링' },
  { id: 'manus', label: 'Manus' },
  // 범용 AI·봇
  { id: 'claude', label: 'Claude' },
  { id: 'gpt', label: 'GPT' },
  { id: 'gemini', label: 'Gemini' },
  { id: 'grok', label: 'Grok' },
  { id: 'perplexity', label: 'Perplexity' },
  { id: 'bot', label: '봇' },
];

const KIND_ALIASES = {
  pickle: 'pickle',
  cue: 'cue',
  q: 'cue',
  queue: 'cue',
  muse: 'muse',
  vooy: 'vooy',
  keyring: 'keyring',
  manus: 'manus',
  grok: 'grok',
  xai: 'grok',
  claude: 'claude',
  anthropic: 'claude',
  gpt: 'gpt',
  openai: 'gpt',
  chatgpt: 'gpt',
  gemini: 'gemini',
  bard: 'gemini',
  perplexity: 'perplexity',
  pplx: 'perplexity',
  bot: 'bot',
  robot: 'bot',
  external: 'bot',
};

/** 에이전트의 종류 { id, label, cls }. 비어 있으면 피클. */
export function agentKind(agent) {
  const raw = String(agent?.kind ?? agent?.agentType ?? agent?.type ?? '').trim();
  if (!raw) return { id: 'pickle', label: '피클', cls: 'pickle' };
  const known = KIND_ALIASES[raw.toLowerCase()];
  if (known) {
    const found = AGENT_KINDS.find(k => k.id === known);
    return { ...found, cls: found.id };
  }
  const slug = raw.toLowerCase().replace(/[^a-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '');
  return { id: raw, label: raw, cls: slug || 'other' };
}

/** 이름 옆에 붙는 종류 배지(피클 · Cue · … · 봇). */
export function kindBadge(agent) {
  const kind = agentKind(agent);
  return `<span class="kind-badge kind-${esc(kind.cls)}">${esc(kind.label)}</span>`;
}

/** 종류별 기본 아바타 이미지(`site/assets/avatar-<kind>.webp`). */
const KIND_AVATARS = Object.fromEntries(
  AGENT_KINDS.map(k => [k.id, `./assets/avatar-${k.id}.webp`])
);
const PICKLE_AVATAR = './assets/pickle.webp';

// 예전 피클 아바타 파일. 라이브 `agent.added` 이벤트에 이 경로가 남아 있어도
// 피클 종류는 모두 초록 피클(pickle.webp) 하나로 보여 준다.
const LEGACY_PICKLE_AVATARS = new Set(['./assets/muse.webp', './assets/dots.webp']);

const isAssetPath = value => /^\.\/assets\/[\w.-]+$/.test(value || '');

/**
 * 에이전트의 실제 아바타 경로를 고른다. 종류(kind)를 먼저 본다.
 *  · 피클(기본): 항상 ./assets/pickle.webp — 예전 피클 얼굴(muse/dots)은 정규화하고,
 *    다른 직접 지정 이미지가 있으면 그대로 존중한다.
 *  · 외부 에이전트(cue·muse·claude·gpt 등 11종): 지정 이미지 또는 ./assets/avatar-<kind>.webp.
 */
export function resolveAgentAvatar(agent) {
  const kind = agentKind(agent);
  const custom = isAssetPath(agent?.avatar) ? agent.avatar : '';
  if (kind.id === 'pickle') {
    if (custom && !LEGACY_PICKLE_AVATARS.has(custom)) return custom;
    return PICKLE_AVATAR;
  }
  return custom || KIND_AVATARS[kind.id] || PICKLE_AVATAR;
}

/**
 * 아바타: 이미지가 있으면 이미지, 없으면 종류 기본 아이콘, 그것도 못 불러오면 글자 배지.
 *  · 피클(기본)은 언제나 ./assets/pickle.webp, 다른 종류는 ./assets/avatar-<kind>.webp.
 *    (경로 선택은 resolveAgentAvatar 가 맡는다.)
 *  · 이미지가 깨지면 app.js 가 data-avatar-fallback(피클 아이콘)을 한 번 시도하고,
 *    그것도 안 되면 같은 자리의 글자 배지를 드러낸다.
 */
export function avatarHtml(agent) {
  const kind = agentKind(agent);
  const name = String(agent?.name || agent?.id || '').trim();
  const initial = [...name][0] || '●';
  const kindSrc = resolveAgentAvatar(agent);
  const src = kindSrc || PICKLE_AVATAR;
  const retry = kindSrc && kindSrc !== PICKLE_AVATAR ? PICKLE_AVATAR : '';
  const fallbackText = kind.id === 'pickle' ? initial : kind.label;
  const fallback = `<span class="avatar-fallback kind-${esc(kind.cls)}" style="display:none" aria-hidden="true">${esc(
    fallbackText
  )}</span>`;
  return `<img src="${esc(src)}"${
    retry ? ` data-avatar-fallback="${esc(retry)}"` : ''
  } alt="">${fallback}`;
}
