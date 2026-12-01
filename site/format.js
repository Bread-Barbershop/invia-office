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
  'agent.added': '피클 입장',
  'agent.removed': '피클 나감',
  'agent.status': '상태 변경',
  'agent.message': '메시지',
  'task.assigned': '지시',
  'task.completed': '완료',
  'metrics.updated': '지표',
  'source.added': '원문 추가',
  'summary.added': '요약 추가',
  'review.added': '검토',
  'outcome.added': '결정',
};

export const eventLabel = type => EVENT_LABELS[type] || String(type || '');
