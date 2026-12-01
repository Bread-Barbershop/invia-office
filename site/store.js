/**
 * Storage port: init() -> {mode, user, error}; listEvents() -> events;
 * appendEvent({id?, meetingId, type, payload}) -> event. Events contain id,
 * meetingId, type, payload, createdAt, actorId and sequence. Implementations must
 * preserve event payloads and handle retries using the same id without writing a
 * second event.
 *
 * 저장소 선택
 *  · `site/supabase-config.js` 에 url 과 publishable 키가 채워져 있으면 Supabase 어댑터
 *    (`store.supabase.js`)를 쓰고, 없거나 비어 있으면 메모리 어댑터를 쓴다.
 *    설정 파일 자체가 없는 팀(템플릿을 그대로 쓴 경우)도 오류 없이 메모리 모드로 열린다.
 *  · 쓰기에 필요한 입장키는 저장소 파일이 아니라 이 브라우저의 localStorage 에만 둔다.
 *    (DB는 해시만 보관하고, 요청마다 서버가 actor_id='web' 을 강제한다.)
 */
import { createSupabaseStore } from './store.supabase.js';

export { createSupabaseStore };

/** 입장키를 담아 두는 localStorage 키 이름 */
export const ROOM_KEY_STORAGE = 'invia-office-key';
/** 예전 회의실 페이지(bread-barbershop.github.io/invia)에서 쓰던 이름. 한 번 더 읽어 준다. */
export const LEGACY_ROOM_KEY_STORAGE = 'invia-meeting-room-key';

export function readRoomKey() {
  try {
    const stored = globalThis.localStorage?.getItem(ROOM_KEY_STORAGE);
    if (stored) return stored;
    const legacy = globalThis.localStorage?.getItem(LEGACY_ROOM_KEY_STORAGE);
    return legacy ? String(legacy).trim() : '';
  } catch {
    return '';
  }
}

export function saveRoomKey(value) {
  try {
    globalThis.localStorage?.setItem(ROOM_KEY_STORAGE, String(value || '').trim());
    globalThis.localStorage?.removeItem(LEGACY_ROOM_KEY_STORAGE);
    return true;
  } catch {
    return false;
  }
}

export function clearRoomKey() {
  try {
    globalThis.localStorage?.removeItem(ROOM_KEY_STORAGE);
    globalThis.localStorage?.removeItem(LEGACY_ROOM_KEY_STORAGE);
  } catch {
    /* localStorage 를 쓸 수 없는 환경(사생활 보호 모드 등)에서는 조용히 넘어간다 */
  }
}

/** 선택 파일인 supabase-config.js 를 읽는다. 없거나 비어 있으면 null(메모리 모드). */
let cachedConfig = null;
let configLoaded = false;
async function loadSupabaseConfig() {
  if (configLoaded) return cachedConfig;
  configLoaded = true;
  try {
    const module = await import('./supabase-config.js');
    const config = module.supabaseConfig || {};
    const url = String(config.url || '').trim();
    const key = String(config.key || '').trim();
    cachedConfig = url && key ? { url, key } : null;
  } catch {
    cachedConfig = null;
  }
  return cachedConfig;
}

/**
 * 화면이 에이전트 입장 안내문에 넣을 공개 설정(Project URL + publishable 키).
 * createStore() 이후에 값이 채워진다. 아직 없으면 null.
 */
export function publicConfig() {
  return cachedConfig ? { ...cachedConfig } : null;
}

/** 키 관리는 서버(DB)에서만 가능하다. 메모리 모드에서는 이유를 알려 준다. */
export const MEMORY_KEY_HINT =
  '메모리 모드에서는 키 관리를 쓸 수 없습니다. site/supabase-config.js 에 Project URL 과 publishable 키를 넣으면 대시보드가 Supabase 모드로 열리고, 그때 관리키로 키를 발급·회수할 수 있습니다.';

/** 메모리 어댑터: 새로고침하면 모든 기록이 사라진다. */
export function createMemoryStore() {
  const events = [];
  const state = { mode: 'memory', user: null, error: null };
  const clone = value => structuredClone(value);
  function canonical(value) {
    if (!value || typeof value !== 'object') return value;
    if (Array.isArray(value)) return value.map(canonical);
    return Object.fromEntries(
      Object.keys(value)
        .sort()
        .map(key => [key, canonical(value[key])])
    );
  }
  return {
    async init() {
      return { ...state };
    },
    async listEvents() {
      return clone(events);
    },
    async appendEvent({ id = crypto.randomUUID(), meetingId, type, payload }) {
      const previous = events.find(event => event.id === id);
      if (previous) {
        if (
          previous.meetingId !== meetingId ||
          previous.type !== type ||
          JSON.stringify(canonical(previous.payload)) !==
            JSON.stringify(canonical(payload))
        )
          throw new Error('같은 이벤트 ID에 다른 내용이 이미 있습니다.');
        return clone(previous);
      }
      const event = {
        id,
        meetingId,
        type,
        payload: clone(payload),
        createdAt: new Date().toISOString(),
        actorId: null,
        sequence: events.length + 1,
      };
      events.push(event);
      return clone(event);
    },
    // 아래 세 개는 서버 저장소에만 있다. 화면은 이 안내 문구를 그대로 보여 준다.
    async listKeys() {
      throw new Error(MEMORY_KEY_HINT);
    },
    async issueKey() {
      throw new Error(MEMORY_KEY_HINT);
    },
    async revokeKey() {
      throw new Error(MEMORY_KEY_HINT);
    },
  };
}

/**
 * 페이지가 처음 열릴 때 한 번 호출한다. 설정이 있으면 Supabase, 없으면 메모리.
 * 입장키는 저장 시점이 아니라 쓰기 시점에 읽으므로, 키를 나중에 입력해도 바로 반영된다.
 */
export async function createStore() {
  const config = await loadSupabaseConfig();
  if (!config) return createMemoryStore();
  return createSupabaseStore({ ...config, roomKey: readRoomKey });
}
