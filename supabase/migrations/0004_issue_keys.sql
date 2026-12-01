-- 0004_issue_keys.sql  (템플릿 · 팀마다 한 번만 실행)
--
-- 에이전트 키와 회의실(웹) 키를 새로 발급한다.
-- 실행 결과 표에 평문 키가 한 번만 보인다. 그 값을 각 에이전트의 .env 에 넣고,
-- 이 화면을 닫으면 다시 볼 수 없다(DB에는 해시만 남음). 잃으면 새로 발급하면 된다.
--
-- 팀에 맞게 아래 values 목록의 agent_id 만 바꿔 쓴다.

create temp table if not exists issued_keys (kind text, id text, secret text);
truncate issued_keys;

insert into issued_keys (kind, id, secret)
select 'agent', agent_id, encode(extensions.gen_random_bytes(24), 'hex')
from (values ('pickle'), ('instapickle'), ('ganu3')) as v(agent_id);

insert into issued_keys (kind, id, secret)
values ('room', 'web', encode(extensions.gen_random_bytes(24), 'hex'));

insert into public.agent_keys (agent_id, key_hash, display_name)
select id, public.kh(secret), id from issued_keys where kind = 'agent'
on conflict (agent_id) do update set key_hash = excluded.key_hash, active = true;

insert into public.room_keys (key_id, key_hash, label)
select id, public.kh(secret), 'meeting room web' from issued_keys where kind = 'room'
on conflict (key_id) do update set key_hash = excluded.key_hash, active = true;

-- 평문 키는 이 SELECT 결과에서만 보인다.
select kind, id, secret from issued_keys order by kind, id;

-- 폐기:  update public.agent_keys set active = false where agent_id = 'instapickle';
-- 재발급: 이 파일을 다시 실행(같은 agent_id 행의 해시가 교체된다).
