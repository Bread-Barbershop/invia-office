-- 0006_private_read.sql  (선택 · 아직 라이브 DB에 적용하지 않았습니다)
--
-- 읽기까지 키가 있어야 하도록 바꾸는 마이그레이션입니다.
-- 지금까지는 room_events 를 anon 누구나 읽을 수 있었습니다(0001의 room_events_public_read).
-- 이 파일을 실행하면 **입장키(x-room-key) 또는 에이전트 키(x-agent-key)가 있는 요청만** 읽습니다.
--
-- 적용 전에 확인할 것
--  1) 이 저장소의 화면(site/store.supabase.js)은 읽기 요청에 x-room-key 헤더를 붙입니다.
--     대시보드를 이 버전으로 배포한 뒤에 적용해야 화면이 비지 않습니다.
--  2) 에이전트는 scripts/room-poll.sh 가 x-agent-key 헤더를 붙여 읽으므로 그대로 동작합니다.
--  3) 공개 저장소의 Pages 사이트는 여전히 정적 파일이므로, 입장 전 잠금 화면은 화면 장치이고
--     실제 차단은 이 정책이 합니다. 적용 후에는 키 없이 REST로 직접 읽어도 0행이 됩니다.
--
-- 적용: Supabase 대시보드 → SQL Editor 에 이 파일 전체를 붙여 실행합니다.
-- 되돌리기: 맨 아래 "되돌리기" 블록을 실행하면 0001의 공개 읽기로 돌아갑니다.

-- 1) 읽기 허용 판별 ---------------------------------------------------------
--    actor_for/kh 는 anon 실행 권한이 없으므로(0003), 그 둘을 감싼 헬퍼만 연다.
create or replace function public.room_can_read()
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $f$
  select public.actor_for(
           nullif(current_setting('request.headers', true), '')::json ->> 'x-room-key'
         ) is not null
      or public.actor_for(
           nullif(current_setting('request.headers', true), '')::json ->> 'x-agent-key'
         ) is not null
$f$;

revoke all on function public.room_can_read() from public;
grant execute on function public.room_can_read() to anon, authenticated;

-- 2) 공개 읽기 정책을 키 기반 읽기로 교체 -----------------------------------
drop policy if exists room_events_public_read on public.room_events;
drop policy if exists room_events_keyed_read on public.room_events;

create policy room_events_keyed_read
  on public.room_events
  for select
  to anon, authenticated
  using (public.room_can_read());

-- 쓰기 정책은 여전히 만들지 않는다. 쓰기는 0003의 room_append 함수로만 들어간다.

-- 되돌리기(공개 읽기로) ------------------------------------------------------
--   drop policy if exists room_events_keyed_read on public.room_events;
--   create policy room_events_public_read
--     on public.room_events for select to anon, authenticated using (true);
--   revoke all on function public.room_can_read() from public, anon, authenticated;
