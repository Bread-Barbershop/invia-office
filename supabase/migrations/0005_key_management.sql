-- 0005_key_management.sql
-- 회의실 웹에서 키를 발급·조회·회수하는 관리 기능
--
-- 전제: 0001 → 0002 → 0003 → 0004 를 먼저 실행한 상태.
--
-- 설계
--  · room_keys 에 is_admin 컬럼을 더해 "관리자 키"를 구분한다. 기존 web 키가 초기 관리자 키가 된다.
--  · 관리자 키(room_keys.is_admin = true and active)만 아래 세 함수를 쓸 수 있다.
--    키 관리하기에서 새로 발급하는 참여자 키는 is_admin = false 이므로 관리 기능에 접근할 수 없다.
--  · 평문 키는 발급 응답에서 한 번만 돌려주고 DB에는 sha256 해시만 남긴다.
--    목록 함수는 해시·평문을 절대 반환하지 않는다(kind, id, label, is_admin, active, created_at 만).
--  · 테이블 직접 접근 권한은 그대로 회수 상태로 두고, 이 세 함수만 anon/authenticated 에게 연다.

-- 1) 관리자 키 구분 --------------------------------------------------------
alter table public.room_keys
  add column if not exists is_admin boolean not null default false;

-- 초기 관리자: 기존 회의실(웹) 키. (0004 가 만든 key_id = 'web' 행)
update public.room_keys set is_admin = true where key_id = 'web';

comment on column public.room_keys.is_admin is
  'true 면 room_list_keys / room_issue_key / room_revoke_key 를 호출할 수 있는 관리자 키';

-- 2) 관리자 키 판별 (내부용) ----------------------------------------------
create or replace function public.room_is_admin(p_key text)
returns boolean
language sql
stable
security definer
set search_path = public, extensions
as $f$
  select exists (
    select 1 from public.room_keys
     where is_admin and active and key_hash = public.kh(p_key)
  )
$f$;

-- 3) 키 목록 --------------------------------------------------------------
create or replace function public.room_list_keys(p_admin_key text)
returns table (
  kind       text,
  id         text,
  label      text,
  is_admin   boolean,
  active     boolean,
  created_at timestamptz
)
language plpgsql
security definer
set search_path = public, extensions
as $f$
begin
  if not public.room_is_admin(p_admin_key) then
    raise exception 'unauthorized' using errcode = '28000';
  end if;

  return query
    select 'agent'::text,
           a.agent_id,
           coalesce(a.display_name, a.agent_id),
           false,
           coalesce(a.active, true),
           a.created_at
      from public.agent_keys a
    union all
    select 'room'::text,
           r.key_id,
           coalesce(r.label, r.key_id),
           r.is_admin,
           coalesce(r.active, true),
           r.created_at
      from public.room_keys r
     order by 1, 2;
end
$f$;

-- 4) 키 발급 --------------------------------------------------------------
--    p_kind = 'agent' → agent_keys(에이전트 폴링 키, actor_id = p_id)
--    p_kind = 'room'  → room_keys(사람이 화면에서 쓰는 참여자 키, actor_id = 'web', is_admin = false)
--    같은 id 로 다시 발급하면 해시가 교체되고 active = true 로 되살아난다(재발급).
create or replace function public.room_issue_key(
  p_admin_key text,
  p_kind      text,
  p_id        text,
  p_label     text
)
returns table (
  kind   text,
  id     text,
  secret text
)
language plpgsql
security definer
set search_path = public, extensions
as $f$
declare
  v_id     text := btrim(coalesce(p_id, ''));
  v_label  text := nullif(btrim(coalesce(p_label, '')), '');
  v_secret text;
begin
  if not public.room_is_admin(p_admin_key) then
    raise exception 'unauthorized' using errcode = '28000';
  end if;

  if p_kind not in ('agent', 'room') then
    raise exception 'kind must be agent or room' using errcode = '23514';
  end if;

  -- 화면·스크립트에서 그대로 쓰는 식별자라 형식을 좁힌다.
  if v_id !~ '^[a-z0-9][a-z0-9._-]{0,63}$' then
    raise exception 'id must be 1-64 chars of a-z 0-9 . _ -' using errcode = '23514';
  end if;

  v_secret := encode(extensions.gen_random_bytes(24), 'hex');

  if p_kind = 'agent' then
    insert into public.agent_keys (agent_id, key_hash, display_name, active)
    values (v_id, public.kh(v_secret), coalesce(v_label, v_id), true)
    on conflict (agent_id) do update
      set key_hash     = excluded.key_hash,
          display_name = coalesce(excluded.display_name, public.agent_keys.display_name),
          active       = true;
  else
    -- 관리자 키의 id 를 참여자 키로 덮어쓰면 해시만 바뀌고 is_admin 이 남아,
    -- 관리자 키가 조용히 교체된다. 그 경로를 막는다(관리자 키 관리는 SQL Editor).
    if exists (select 1 from public.room_keys where key_id = v_id and is_admin) then
      raise exception '관리자 키의 id로는 참여자 키를 발급할 수 없습니다' using errcode = '23514';
    end if;

    insert into public.room_keys (key_id, key_hash, label, is_admin, active)
    values (v_id, public.kh(v_secret), coalesce(v_label, v_id), false, true)
    on conflict (key_id) do update
      set key_hash = excluded.key_hash,
          label    = coalesce(excluded.label, public.room_keys.label),
          active   = true;
  end if;

  return query select p_kind, v_id, v_secret;
end
$f$;

-- 5) 키 회수 --------------------------------------------------------------
--    행을 지운다. 관리자 키를 지워 회의실이 잠기는 일을 막기 위해
--    · 마지막으로 남은 활성 관리자 키
--    · 지금 이 요청에 쓰고 있는 관리자 키
--    는 회수하지 않는다. 관리자 키 교체는 SQL Editor 에서 한다(README 참고).
create or replace function public.room_revoke_key(
  p_admin_key text,
  p_kind      text,
  p_id        text
)
returns void
language plpgsql
security definer
set search_path = public, extensions
as $f$
declare
  v_id      text := btrim(coalesce(p_id, ''));
  v_admins  bigint;
  v_hash    text;
  v_isadmin boolean;
begin
  if not public.room_is_admin(p_admin_key) then
    raise exception 'unauthorized' using errcode = '28000';
  end if;

  if p_kind = 'agent' then
    delete from public.agent_keys where agent_id = v_id;
    if not found then
      raise exception 'key not found' using errcode = 'P0001';
    end if;
    return;
  end if;

  if p_kind <> 'room' then
    raise exception 'kind must be agent or room' using errcode = '23514';
  end if;

  select r.is_admin, r.key_hash into v_isadmin, v_hash
    from public.room_keys r where r.key_id = v_id;

  if not found then
    raise exception 'key not found' using errcode = 'P0001';
  end if;

  if v_isadmin then
    if v_hash = public.kh(p_admin_key) then
      raise exception '사용 중인 관리자 키는 회수할 수 없습니다' using errcode = '23514';
    end if;
    select count(*) into v_admins
      from public.room_keys
     where is_admin and active;
    if v_admins <= 1 then
      raise exception '마지막 관리자 키는 회수할 수 없습니다' using errcode = '23514';
    end if;
  end if;

  delete from public.room_keys where key_id = v_id;
end
$f$;

-- 6) 노출 범위 ------------------------------------------------------------
--    목록·발급·회수 세 함수만 anon/authenticated 에게 실행 허용.
--    테이블 직접 GRANT 는 0002 에서 이미 회수했고 여기서도 다시 막는다.
revoke all on function public.room_is_admin(text) from public, anon, authenticated;
revoke all on function public.room_list_keys(text) from public;
revoke all on function public.room_issue_key(text, text, text, text) from public;
revoke all on function public.room_revoke_key(text, text, text) from public;

grant execute on function public.room_list_keys(text) to anon, authenticated;
grant execute on function public.room_issue_key(text, text, text, text) to anon, authenticated;
grant execute on function public.room_revoke_key(text, text, text) to anon, authenticated;

revoke all on public.agent_keys from anon, authenticated, public;
revoke all on public.room_keys  from anon, authenticated, public;

-- 관리자 키를 하나 더 만들거나 다른 팀 키를 관리자로 지정할 때 (SQL Editor):
--   update public.room_keys set is_admin = true where key_id = 'web';
--   update public.room_keys set is_admin = false where key_id = '<참여자 키 id>';
