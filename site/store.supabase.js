/**
 * Supabase 저장소 어댑터 — meeting-room/site/store.js 의 createSupabaseStore() 자리.
 *
 * 설계
 *  · 읽기: anon(publishable) 키로 `room_events` 를 그대로 SELECT (RLS 정책이 허용한 경우).
 *          비공개 읽기 정책(0006_private_read.sql)을 적용한 팀을 위해 입장키를 x-room-key
 *          헤더로 함께 보낸다. 공개 읽기 정책만 있으면 이 헤더는 그냥 무시된다.
 *  · 쓰기: `rpc/room_append` 한 곳으로만. 회의실 입장키(p_key)가 있어야 하며,
 *          DB가 actor_id='web' 을 서버에서 강제한다.
 *          (에이전트는 같은 함수를 x-agent-key 헤더로 호출하고 actor_id가 자기 id로 기록된다.)
 *  · 키 관리: `room_list_keys` / `room_issue_key` / `room_revoke_key` 는 관리자 키(is_admin)로만
 *            호출되는 SECURITY DEFINER RPC. 목록에는 해시·평문이 오지 않고, 발급 응답의
 *            평문 키는 그 한 번만 화면에 보여 준다. 회의실 관리키는 저장하지 않고 메모리에만 둔다.
 *  · 외부 라이브러리 없음: npm 설치·CDN 없이 GitHub Pages에서 그대로 동작.
 *
 * 사용
 *   import { createSupabaseStore } from './store.supabase.js';
 *   import { supabaseConfig } from './supabase-config.js';
 *   const store = createSupabaseStore({ ...supabaseConfig, roomKey: () => localStorage.getItem('…') || '' });
 *
 * 보안: 여기에 들어가는 키는 publishable 과 "회의실 입장키"뿐이다.
 *       service_role(secret) 키는 절대 브라우저 코드에 넣지 않는다.
 */

const TABLE = 'room_events';
const READ_KEY_HEADER = 'x-room-key';
const RPC = 'room_append';
const RPC_LIST_KEYS = 'room_list_keys';
const RPC_ISSUE_KEY = 'room_issue_key';
const RPC_REVOKE_KEY = 'room_revoke_key';
const PAGE = 1000; // PostgREST 기본 최대 행 수

function canonical(value) {
  if (!value || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map(canonical);
  return Object.fromEntries(
    Object.keys(value)
      .sort()
      .map(key => [key, canonical(value[key])])
  );
}
const stable = value => JSON.stringify(canonical(value));

/** DB행 → 화면용 키 항목. 해시·평문은 애초에 오지 않는다. */
function toKeyRow(row = {}) {
  const id = String(row.id ?? '');
  return {
    kind: row.kind === 'agent' ? 'agent' : 'room',
    id,
    label: String(row.label ?? '') || id,
    isAdmin: row.is_admin === true,
    active: row.active !== false,
    createdAt: row.created_at ?? null,
  };
}

function toEvent(row) {
  return {
    id: row.id,
    meetingId: row.meeting_id,
    type: row.type,
    payload: row.payload ?? {},
    createdAt: row.created_at,
    actorId: row.actor_id ?? null,
    sequence: Number(row.sequence),
  };
}

export function createSupabaseStore({
  url,
  key,
  roomKey = '',
  fetchImpl = globalThis.fetch,
} = {}) {
  if (!url || !key) throw new Error('Supabase URL과 publishable 키가 필요합니다.');
  if (typeof fetchImpl !== 'function') throw new Error('fetch를 사용할 수 없습니다.');
  const base = url.replace(/\/+$/, '') + '/rest/v1';
  const headers = {
    apikey: key,
    Authorization: `Bearer ${key}`,
    'Content-Type': 'application/json',
  };
  const state = { mode: 'supabase', user: null, error: null };
  // 입장키는 저장 직후부터 반영되어야 하므로 문자열과 함수 둘 다 받는다.
  const roomKeyValue = () =>
    String((typeof roomKey === 'function' ? roomKey() : roomKey) || '').trim();
  // 읽기 요청에만 붙는 헤더. 0006 비공개 읽기 정책이 이 헤더로 입장키를 확인한다.
  const readHeaders = () => {
    const value = roomKeyValue();
    return value ? { ...headers, [READ_KEY_HEADER]: value } : { ...headers };
  };
  // 회의실 관리키는 저장하지 않는다. 호출할 때 인자로만 받는다.
  const adminKeyValue = value => {
    const admin = String(value || '').trim();
    if (!admin) throw new Error('관리키를 입력해 주세요.');
    return admin;
  };

  async function check(res, what) {
    if (res.ok) return res;
    let body = null;
    try {
      body = await res.json();
    } catch {
      /* 본문이 없거나 JSON이 아니면 상태 코드만 남긴다 */
    }
    const message = body?.message || body?.error || `${res.status}`;
    const error = new Error(`${what} 실패: ${message}`);
    error.status = res.status;
    error.code = body?.code;
    throw error;
  }

  return {
    /** 연결 상태만 알려준다. 실패해도 throw하지 않고 error 필드로 돌려준다. */
    async init() {
      try {
        await check(
          await fetchImpl(`${base}/${TABLE}?select=id&limit=1`, { headers: readHeaders() }),
          '연결 확인'
        );
        state.error = null;
        state.mode = 'supabase';
      } catch (e) {
        state.error = e.message;
        state.mode = 'error';
      }
      return { ...state };
    },

    async listEvents() {
      const events = [];
      for (let from = 0; ; from += PAGE) {
        const res = await check(
          await fetchImpl(`${base}/${TABLE}?select=*&order=sequence.asc`, {
            headers: { ...readHeaders(), Range: `${from}-${from + PAGE - 1}` },
          }),
          '이벤트 목록 조회'
        );
        const rows = await res.json();
        events.push(...rows.map(toEvent));
        if (rows.length < PAGE) break;
      }
      return events;
    },

    async appendEvent({ id = crypto.randomUUID(), meetingId, type, payload }) {
      const keyValue = roomKeyValue();
      if (!keyValue)
        throw new Error('입장키가 없습니다. 먼저 대시보드에 입장해 주세요.');
      const res = await check(
        await fetchImpl(`${base}/rpc/${RPC}`, {
          method: 'POST',
          headers,
          body: JSON.stringify({
            p_key: keyValue,
            p_id: id,
            p_meeting_id: meetingId,
            p_type: type,
            p_payload: payload,
          }),
        }),
        '이벤트 추가'
      );
      return toEvent(await res.json());
    },

    /** 관리키가 맞으면 키 목록(해시 없음)을 돌려준다. 틀리면 403 오류. */
    async listKeys(adminKey) {
      const value = adminKeyValue(adminKey);
      const res = await check(
        await fetchImpl(`${base}/rpc/${RPC_LIST_KEYS}`, {
          method: 'POST',
          headers,
          body: JSON.stringify({ p_admin_key: value }),
        }),
        '키 목록 조회'
      );
      const body = await res.json();
      const rows = Array.isArray(body) ? body : body ? [body] : [];
      return rows.map(toKeyRow);
    },

    /** 새 키를 발급한다. 돌려주는 secret(평문)은 지금 한 번만 볼 수 있다. */
    async issueKey({ adminKey, kind, id: keyId, label = '' } = {}) {
      const value = adminKeyValue(adminKey);
      const res = await check(
        await fetchImpl(`${base}/rpc/${RPC_ISSUE_KEY}`, {
          method: 'POST',
          headers,
          body: JSON.stringify({
            p_admin_key: value,
            p_kind: kind,
            p_id: String(keyId || '').trim(),
            p_label: String(label || '').trim(),
          }),
        }),
        '키 발급'
      );
      const body = await res.json();
      const row = Array.isArray(body) ? body[0] : body;
      if (!row?.secret) throw new Error('키 발급 응답에 키가 없습니다.');
      return { ...toKeyRow({ ...row, kind: row.kind }), secret: String(row.secret) };
    },

    /** 키를 회수(삭제)한다. 마지막 회의실 관리키는 DB가 거부한다. */
    async revokeKey({ adminKey, kind, id: keyId } = {}) {
      const value = adminKeyValue(adminKey);
      await check(
        await fetchImpl(`${base}/rpc/${RPC_REVOKE_KEY}`, {
          method: 'POST',
          headers,
          body: JSON.stringify({
            p_admin_key: value,
            p_kind: kind,
            p_id: String(keyId || '').trim(),
          }),
        }),
        '키 회수'
      );
      return true;
    },
  };
}

/** 메모리 저장소는 붙이지 않는다.
 *  createStore() 쪽 분기는 store.js 주석의 예시를 따른다. */
export { stable as _stableForTests };
