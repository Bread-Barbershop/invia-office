-- 0002_agent_keys.sql
-- 에이전트 인증 키 · 회의실(웹) 키
--
-- 원칙
--  · 평문 키는 DB에 저장하지 않는다. sha256 해시만 저장하고, 대조는 SQL 함수 안에서 한다.
--  · 두 테이블은 anon/authenticated에 권한을 주지 않는다 → REST로 읽거나 쓸 수 없다.
--  · 키 발급·폐기는 SQL Editor(관리자)에서만 한다.

create table if not exists public.agent_keys (
  agent_id     text        primary key,            -- 예: pickle, instapickle, ganu3
  key_hash     text        not null unique,        -- sha256(hex) of the agent key
  display_name text,                               -- 사람이 읽을 이름(선택)
  active       boolean     default true,           -- 폐기는 false 또는 행 삭제
  created_at   timestamptz default now()
);

create table if not exists public.room_keys (
  key_id     text        primary key,              -- 보통 'web'
  key_hash   text        not null unique,
  label      text,
  active     boolean     default true,
  created_at timestamptz default now()
);

alter table public.agent_keys enable row level security;
alter table public.room_keys  enable row level security;

-- RLS만으로는 부족하다. Supabase가 새 테이블에 기본 권한을 주도록 설정돼 있을 수 있으므로
-- 명시적으로 회수한다(실측: 이 회수 후 anon 조회가 401 permission denied).
revoke all on public.agent_keys from anon, authenticated, public;
revoke all on public.room_keys  from anon, authenticated, public;
