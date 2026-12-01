-- 0001_room_events.sql
-- 회의실 이벤트 저장소 (이벤트 소싱 로그)
--
-- 이 파일과 0002~0006을 Supabase 대시보드 → SQL Editor에서 위에서부터 실행합니다.
-- 이벤트 1건 = 회의에서 일어난 일 1개(회의 등록, 원문 추가, 요약, 검토, 결정 …).
-- 화면은 항상 "이벤트 전체 → 현재 상태"로 그리므로 행을 수정·삭제하지 않고 덧붙이기만 합니다.

create table if not exists public.room_events (
  id          uuid        primary key,                          -- 화면이 만든 이벤트 ID = 재전송 멱등키
  meeting_id  text        not null,                             -- 어느 회의의 이벤트인지
  type        text        not null,                             -- meeting.created, summary.added 등
  payload     jsonb       not null default '{}'::jsonb,         -- 내용 그대로 보존
  actor_id    text,                                             -- 올린 주체(에이전트 ID 또는 'web')
  created_at  timestamptz not null default now(),
  sequence    bigint      generated always as identity unique   -- 전체 순서(단조 증가, 폴링 기준)
);

create index if not exists room_events_meeting_seq_idx
  on public.room_events (meeting_id, sequence);
create index if not exists room_events_type_idx
  on public.room_events (type);

alter table public.room_events enable row level security;

-- 읽기: 정적 페이지가 로그인 없이 현황판을 그릴 수 있도록 공개.
-- 쓰기: 정책을 만들지 않는다 → 직접 INSERT는 항상 거부되고, 아래 0003의 함수로만 들어온다.
create policy room_events_public_read
  on public.room_events
  for select
  to anon, authenticated
  using (true);

-- 회의·피클 기록을 외부에 노출하고 싶지 않은 팀은 `0006_private_read.sql`을 실행해
-- 읽기까지 키(입장키 x-room-key 또는 에이전트 키 x-agent-key)를 요구하게 바꿀 수 있습니다.
