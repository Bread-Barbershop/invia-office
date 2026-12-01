-- 0003_room_append.sql
-- 키 검증과 이벤트 추가를 DB 안에서 끝내는 함수들 (Edge Function 없이 동작하는 이유)
--
-- 브라우저와 스크립트는 anon(publishable) 키로 REST를 호출하고,
-- 서버 행동의 권한 판단은 아래 SECURITY DEFINER 함수가 대신한다.
--  · x-agent-key 헤더(또는 p_key) → agent_keys/room_keys와 해시 대조
--  · 통과하면 actor_id를 서버가 강제로 기록(클라이언트가 남의 이름으로 쓸 수 없다)
--  · 같은 id 재전송은 새 행을 만들지 않고 기존 행을 돌려준다(멱등)

-- 1) 해시 유틸 ------------------------------------------------------------
create or replace function public.kh(p text)
returns text
language sql
immutable
set search_path to public, extensions
as $f$
  select encode(extensions.digest(coalesce(p, ''), 'sha256'), 'hex')
$f$;

-- 2) 키 → actor_id ------------------------------------------------------
--    활성 에이전트 키면 agent_id, 회의실(웹) 키면 'web', 아니면 null
create or replace function public.actor_for(p_key text)
returns text
language sql
stable
security definer
set search_path to public, extensions
as $f$
  select coalesce(
    (select agent_id from public.agent_keys where active and key_hash = public.kh(p_key) limit 1),
    (select 'web' from public.room_keys where active and key_hash = public.kh(p_key) limit 1)
  )
$f$;

-- 3) 이벤트 추가 --------------------------------------------------------
--    p_key 가 null 이면 요청 헤더 x-agent-key 를 쓴다(에이전트 폴링 스크립트 경로).
--    웹 화면은 p_key 자리에 회의실 키를 넣는다(actor 는 'web').
create or replace function public.room_append(
  p_key text,
  p_id uuid,
  p_meeting_id text,
  p_type text,
  p_payload jsonb
)
returns public.room_events
language plpgsql
security definer
set search_path to public, extensions
as $f$
declare
  v_key   text;
  v_actor text;
  v_id    uuid;
  v_row   public.room_events;
begin
  v_key := current_setting('request.headers', true)::json ->> 'x-agent-key';
  if p_key is not null then
    v_key := p_key;
  end if;

  v_actor := public.actor_for(v_key);
  if v_actor is null then
    raise exception 'unauthorized' using errcode = '28000';
  end if;

  v_id := coalesce(p_id, gen_random_uuid());

  insert into public.room_events (id, meeting_id, type, payload, actor_id)
  values (v_id, p_meeting_id, p_type, p_payload, v_actor)
  on conflict (id) do nothing;

  select * into v_row from public.room_events where id = v_id;

  if v_row.meeting_id is distinct from p_meeting_id
     or v_row.type is distinct from p_type
     or v_row.payload is distinct from p_payload then
    raise exception 'event id conflict' using errcode = '23505';
  end if;

  return v_row;
end
$f$;

-- 4) 노출 범위 ----------------------------------------------------------
--    room_append 만 anon/authenticated 에게 실행 허용. 나머지 두 함수는 잠근다.
revoke execute on function public.kh(text) from public, anon, authenticated;
revoke execute on function public.actor_for(text) from public, anon, authenticated;
revoke execute on function public.room_append(text, uuid, text, text, jsonb) from public;
grant  execute on function public.room_append(text, uuid, text, text, jsonb) to anon, authenticated;
