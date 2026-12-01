-- 0007_db_stats.sql
-- 관제 탭의 Supabase 카드(source: "supabase")가 읽는 DB 용량·행 수 통계 RPC.
--
--   POST /rest/v1/rpc/room_db_stats
--   헤더  x-room-key(사람·입장키) 또는 x-agent-key(에이전트)  중 하나가 유효해야 값을 돌려준다.
--   응답(JSON 한 건)
--     db_bytes        pg_database_size(current_database()) — 무료 플랜 한도 500MB 대비 현재 사용량
--     db_limit_bytes  524288000 (= 500MB, 무료 플랜 DB 한도)
--     event_count     room_events 총 행 수
--     events_24h      최근 24시간 동안 생성된 room_events 수
--     events_7d       최근 7일(오늘 포함) 일별 이벤트 수 [{ "date": "YYYY-MM-DD", "count": n }, …] 오래된 날 → 오늘
--                     (일별 구분은 Asia/Seoul KST 기준)
--     tables          public 스키마 테이블별 크기(큰 순) [{ "name": "room_events", "bytes": n }, …]
--     checked_at      now()
--
-- 적용: Supabase 대시보드 → SQL Editor 에 이 파일 전체를 붙여 실행합니다.
--       0006(비공개 읽기) 없이도 동작하고, 0006 뒤에 실행해도 됩니다. 되돌리기는 맨 아래.
--
-- 설계
--  · 키 판별은 0003의 actor_for(x-agent-key / x-room-key)를 그대로 쓴다. 새 테이블·새 권한은 만들지 않는다.
--  · SECURITY DEFINER 라 테이블 RLS·직접 권한과 무관하게 행 수를 셀 수 있고,
--    함수 실행 권한만 anon/authenticated 에 연다(키 없으면 28000 unauthorized).
--  · 읽기만 한다. 어떤 값도 쓰지 않는다.

create or replace function public.room_db_stats()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, extensions, pg_catalog
as $f$
declare
  v_headers jsonb;
  v_ok      boolean;
  v_bytes   bigint;
  v_count   bigint;
  v_24h     bigint;
  v_series  jsonb;
  v_tables  jsonb;
begin
  -- 1) 키 확인 — 유효한 입장키(x-room-key) 또는 에이전트 키(x-agent-key)
  v_headers := coalesce(nullif(current_setting('request.headers', true), '')::jsonb, '{}'::jsonb);
  v_ok := public.actor_for(nullif(v_headers ->> 'x-room-key', '')) is not null
       or public.actor_for(nullif(v_headers ->> 'x-agent-key', '')) is not null;
  if not v_ok then
    raise exception 'unauthorized' using errcode = '28000';
  end if;

  -- 2) DB 전체 크기 (무료 플랜 500MB 한도 대비)
  select pg_database_size(current_database()) into v_bytes;

  -- 3) 행 수
  select count(*) into v_count from public.room_events;
  select count(*) into v_24h
    from public.room_events
   where created_at >= now() - interval '24 hours';

  -- 4) 최근 7일 일별 이벤트 수 — 이벤트가 없는 날도 count 0 으로 채운다.
  --    날짜 경계는 화면과 같은 Asia/Seoul(KST) 자정이다.
  select coalesce(
           jsonb_agg(
             jsonb_build_object('date', to_char(d.day, 'YYYY-MM-DD'), 'count', coalesce(c.n, 0))
             order by d.day
           ),
           '[]'::jsonb
         )
    into v_series
    from (
      select generate_series(
               (now() at time zone 'Asia/Seoul')::date - interval '6 days',
               (now() at time zone 'Asia/Seoul')::date,
               interval '1 day'
             )::date as day
    ) d
    left join lateral (
      select count(*) as n
        from public.room_events e
       where e.created_at >= (d.day::timestamp at time zone 'Asia/Seoul')
         and e.created_at <  ((d.day + 1)::timestamp at time zone 'Asia/Seoul')
    ) c on true;

  -- 5) 테이블별 크기 — 500MB 를 무엇이 차지하는지(큰 순, 큰 것 8개)
  select coalesce(
           jsonb_agg(jsonb_build_object('name', t.relname, 'bytes', t.bytes) order by t.bytes desc),
           '[]'::jsonb
         )
    into v_tables
    from (
      select c.relname, pg_total_relation_size(c.oid) as bytes
        from pg_class c
        join pg_namespace n on n.oid = c.relnamespace
       where n.nspname = 'public'
         and c.relkind = 'r'
       order by bytes desc
       limit 8
    ) t;

  return jsonb_build_object(
    'db_bytes',       v_bytes,
    'db_limit_bytes', 524288000,
    'event_count',    v_count,
    'events_24h',     v_24h,
    'events_7d',      v_series,
    'tables',         v_tables,
    'checked_at',     now()
  );
end
$f$;

revoke all on function public.room_db_stats() from public;
grant execute on function public.room_db_stats() to anon, authenticated;

-- 되돌리기 ------------------------------------------------------------------
--   revoke all on function public.room_db_stats() from public, anon, authenticated;
--   drop function if exists public.room_db_stats();
