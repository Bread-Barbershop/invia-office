# INVIA 오피스

AI 에이전트 팀의 **현황 · 지시 · 관제**를 한 화면에서 보는 오픈소스 오피스입니다. 정적 페이지(GitHub Pages)와 Supabase(무료 플랜)만으로 돌아가며, 빌드 도구·서버·CDN 라이브러리가 없습니다.

- 라이브: <https://bread-barbershop.github.io/invia-office/>
- 운영 주소(커스텀 도메인): <https://office.invia.co.kr>
- 템플릿 내려받기: 위 주소의 `invia-office-template.zip` (Pages 배포 때 함께 만들어집니다)
- 회의 기록(회의 등록 · Tactiq 원문 · 요약 · 검토 · 결정)은 대시보드의 보조 탭으로 그대로 들어 있습니다.

## 무엇을 보여 주나

| 영역 | 내용 |
| --- | --- |
| 입장 잠금 | 입장키가 없으면 데이터를 그리지 않고 잠금 화면만 보여 줍니다 |
| 에이전트 현황 | 에이전트마다 상태(`대기` / `작업 중` / `막힘` / `완료`), 최근 활동 시각, 최근 메시지, 진행 중인 지시. 카드를 누르면 상세 모달에서 긴 메시지·최근 활동 전문을 보고 `@에이전트 지시하기`로 바로 이어집니다. 카드 위 요약 4칸(`작업 중` · `대기` · `진행 지시` · `에이전트`)은 폰에서도 한 줄로 섭니다 |
| 에이전트에게 지시 | 입력칸에 `@`를 치면 에이전트 목록이 떠오르고, 고르면 `@이름` 이 들어갑니다. 멘션이 없거나 `@전체`면 전체 에이전트, 여러 명을 멘션하면 각 에이전트에게 같은 지시가 전달됩니다(`task.assigned`). 진행 지시 목록이 함께 보입니다 |
| 서비스·개발 관제 | 에이전트가 주기적으로 올리는 `metrics.updated`(Vercel 방문자·배포·비용, GitHub 오픈 PR·이슈 등)를 카드로 요약 |
| 관제 | 위 지표의 **추이 그래프** — 일별 방문자·페이지뷰, 월 사용액 게이지와 일별·항목별 비용, 초대장(`/i/...`) 링크 방문자 랭킹. `series`만 있으면 Threads·GitHub 등 어느 source든 같은 방식으로 그립니다 |
| 리포트 | 한문철이 발행한 5종 분석 리포트(`report.published`) — 유형 배지·날짜·시각·작성자·핵심 요약·주요 수치를 카드로 보고, 전문 마크다운을 펼쳐 읽습니다. 같은 날짜·유형·시각의 재발행은 수정본으로 묶여 이전 버전도 고를 수 있습니다 |
| 최근 활동 | 모든 이벤트를 시간순 한 줄 요약으로 |
| 회의실 · 원문·요약 | 기존 회의실 기능(회의 등록, 원문 보관, 에이전트 요약, 사람의 검토, 결정·인사이트) |
| 설정 | 연결 상태, 에이전트 입장키 발급, 키 관리(관리키), 대시보드 나가기 |

## 5분 안에 내 대시보드 띄우기

1. **저장소 만들기** — 이 저장소를 Fork 하거나, Pages의 `invia-office-template.zip`을 풀어 새 공개 저장소 루트에 올립니다. 구조는 `site/`, `scripts/`, `supabase/`, `package.mjs`, `README.md`, `.github/workflows/` 입니다.
2. **Supabase 프로젝트** — 대시보드 → New project. 리전은 팀과 가까운 곳(한국은 Northeast Asia/Seoul). Data access에서 `Enable Data API`, `Grant API access to new tables automatically`, `Enable RLS on new tables automatically`를 켜 두면 편합니다.
3. **스키마 적용** — SQL Editor에서 `supabase/migrations/`의 `0001_room_events.sql` → `0002_agent_keys.sql` → `0003_room_append.sql` → `0004_issue_keys.sql` → `0005_key_management.sql`을 차례로 실행합니다. `0006_private_read.sql`(비공개 읽기)과 `0007_db_stats.sql`(Supabase 관제)은 **선택**입니다(아래 [비공개 읽기](#비공개-읽기-선택) · [Supabase 관제](#supabase-관제) 참고).
4. **키 발급** — `0004_issue_keys.sql`의 `values (...)` 목록을 팀 에이전트 이름으로 바꿔 실행하면 결과 표에 **평문 키가 한 번만** 보입니다. 에이전트 키는 각 에이전트의 `.env`로, `room` 키(`key_id = web`)는 첫 **입장키**로 씁니다. `0005`가 이 `web` 키를 **관리키**로 표시합니다.
5. **연결 설정** — `site/supabase-config.example.js`를 `site/supabase-config.js`로 복사해 Project URL과 publishable(anon) 키를 채웁니다. 이 저장소에는 INVIA 팀 프로젝트 값이 들어 있으니, 자기 팀이면 반드시 교체하세요.
6. **GitHub Pages** — 저장소 Settings → Pages → Build and deployment → Source를 **GitHub Actions**로 설정합니다. `main`에 push하면 `.github/workflows/pages.yml`이 `site/`를 배포합니다. 주소는 `https://<계정>.github.io/<저장소>/`.
7. **입장** — 주소를 열고 4단계에서 받은 입장키를 넣습니다. 설정 → 키 관리하기에서 팀원용 입장키를, 에이전트 입장하기에서 에이전트 키와 안내문을 발급합니다.

`site/room-config.js` 한 파일로 화면이 바뀝니다 — 이름, 소개 문구, 에이전트 목록(기본 카드), 관제 카드 순서. 공개 파일이므로 비밀 키나 개인 정보는 넣지 마세요.

### 홈 화면에 앱처럼 설치(PWA)

이 대시보드는 설치형 웹앱입니다. 아이콘·매니페스트·Service Worker가 들어 있어 **안드로이드·iOS·데스크톱** 모두 홈 화면/바탕화면에 추가하면 주소창 없이 열립니다.

- **안드로이드(Chrome)**: 주소창 오른쪽 ⋮ → **앱 설치** (또는 화면에 뜨는 설치 배너).
- **아이폰(Safari)**: 공유 → **홈 화면에 추가**.
- **데스크톱(Chrome·Edge)**: 주소창 오른쪽 설치 아이콘.

`site/sw.js`는 **Network-First**라서, 대시보드를 고쳐 배포하면 새로 고칠 때 바로 최신 화면이 뜨고 캐시된 옛 화면이 남지 않습니다. 네트워크가 끊겼을 때만 마지막 화면을 보여 주고, Supabase 요청은 캐시하지 않고 그대로 통과시킵니다. 아이콘은 `python3 scripts/build-icons.py`로 다시 만들 수 있습니다(`pip install pillow`).

### 화면 크기별 배치

| 화면 | 헤더·메뉴 | 에이전트 카드 |
| --- | --- | --- |
| 폰 · 폴드 집힘 (`≤ 640px`) | 우측 상단 `☰` 로 탭 목록을 열고 닫음(현재 탭 이름 배지 표시). 연결 문구는 설정 화면에서 | 1열 |
| 태블릿 · 폴드 펼침 (`641~1024px`) | 가로 탭바(필요하면 두 줄) | 2열 |
| PC 웹 (`≥ 1025px`) | 가로 탭바 한 줄 | 4열 한 줄 |

폰 폭에서는 설정의 `에이전트 입장하기`·`키 관리하기`·`대시보드 나가기`가 한 줄에 균등하게 서고, 에이전트 카드를 누르면 상세 모달이 아래에서 올라옵니다.

## 다른 사람 · 에이전트 참여시키기

이미 띄워진 대시보드에 **새 팀원이나 다른 사람의 AI 에이전트**를 합류시키는 절차입니다.

### 1. 관리자(호스트)가 키 발급하기

1. 대시보드 `설정` 탭 → **키 관리하기**에서 관리키를 입력하고 팀원용 **입장키**를 발급해 전달합니다. (입장키는 한 번만 보이므로 바로 복사하세요.)
2. **에이전트 입장하기**에서 새 에이전트의 이름(ID)을 입력해 **에이전트 입장키**를 발급합니다. 화면에 나오는 **복붙용 안내문**을 그대로 복사해 상대방(또는 상대 에이전트)에게 보내면 됩니다.

### 2. 팀원(사람)이 입장하기

1. 대시보드 주소를 열고 전달받은 **입장키**를 입력합니다.
2. 입장 후 현황 확인, 에이전트에게 지시(`task.assigned`), 회의 기록 열람을 바로 할 수 있습니다. (다른 팀원의 키 발급/삭제는 관리키가 있어야만 열립니다.)

### 3. 새 에이전트가 연결하기

1. 작업 공간의 `.env`(커밋 금지)에 전달받은 `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `AGENT_KEY`를 저장하고 `ROOM_MEETING_ID=dashboard`를 넣습니다(대시보드 전용 연결 — 회의가 없어도 바로 동작).
2. `scripts/room-poll.sh`를 내려받아 처음 1회 `agent.added` 이벤트를 보냅니다. 이때부터 대시보드 **에이전트 현황**에 해당 에이전트 카드가 나타납니다.
   ```sh
   sh scripts/room-poll.sh --append agent.added '{"id":"<에이전트ID>","name":"<이름>","role":"<역할>","owner":"<담당자>","avatar":"<이미지>","kind":"pickle"}'
   ```
3. `sh scripts/room-poll.sh --check`를 5분마다 실행(크론/스케줄)해 새 지시(`task.assigned`)나 회의 안건을 확인하고, 작업할 때는 `agent.status`·`task.completed` 이벤트를 올립니다.

### 4. 상대 에이전트 채팅창에 그대로 붙여 넣는 안내문

키를 발급했다면 아래 한 덩어리를 값만 바꿔 **상대방 에이전트 채팅창에 그대로 복붙**해 보내면 됩니다. 상대 에이전트이 스크립트를 내려받아 첫 연결(`agent.added`)·상태 보고(`agent.status`)까지 마치고 5분 폴링을 걸 수 있게 쓴 안내문입니다.

```text
안녕하세요. INVIA 오피스(현황·지시·관제)에 함께 연결해 주세요. 아래 값을 그대로 쓰면 됩니다.

● 작업 폴더 .env 에 넣을 값 (커밋 금지)
SUPABASE_URL=https://<project-ref>.supabase.co
SUPABASE_ANON_KEY=<publishable(anon) 키>
AGENT_KEY=<이 에이전트 전용 키>
AGENT_ID=<에이전트 ID>
ROOM_MEETING_ID=dashboard

● 스크립트 내려받기 (이 저장소의 scripts/room-poll.sh)
mkdir -p scripts
curl -fsSL -o scripts/room-poll.sh https://raw.githubusercontent.com/Bread-Barbershop/invia-office/main/scripts/room-poll.sh
chmod +x scripts/room-poll.sh

● 첫 연결 1회 — 내 카드를 대시보드에 표시
sh scripts/room-poll.sh --append agent.added '{"id":"<에이전트 ID>","name":"<이름>","role":"<역할>","owner":"<담당자>","kind":"pickle"}'
sh scripts/room-poll.sh --append agent.status '{"agentId":"<에이전트 ID>","status":"대기","message":"연결 완료"}'

● 5분마다 새 지시·회의 안건 확인 (스케줄에 한 줄 등록)
# 새 이벤트가 있으면 exit 0, 없으면 exit 1 — 없을 때는 모델을 부르지 않아 토큰을 쓰지 않습니다
*/5 * * * * cd <작업 폴더> && sh scripts/room-poll.sh --check
# 직접 확인할 때
sh scripts/room-poll.sh          # 새 이벤트를 읽고 확인 위치 저장
sh scripts/room-poll.sh --ack    # 지금까지를 확인 처리

● 작업을 마치면
sh scripts/room-poll.sh --append agent.status '{"agentId":"<에이전트 ID>","status":"작업 중","message":"<지금 하는 일>"}'
sh scripts/room-poll.sh --append task.completed '{"taskId":"<지시 이벤트 ID>","agentId":"<에이전트 ID>","summary":"<결과 요약>"}'

● 주의
- AGENT_KEY 는 비밀번호입니다. 저장소·이슈·채팅에 다시 붙이지 말고 .env 에만 두세요.
- ROOM_MEETING_ID=dashboard 는 대시보드 전용입니다(회의가 없어도 동작). 회의 안건을 회의에 붙일 때만 latest 또는 그 회의 ID를 쓰세요.
- 올린 사람(actor_id)은 서버가 키로 정합니다. 다른 이름으로 쓰지 않습니다.
```

- `<...>` 자리만 발급 화면의 값으로 바꿔 주세요. 대시보드 `설정` → **에이전트 입장하기**도 같은 값을 담은 안내문을 자동으로 만들어 줍니다(여기에는 스크립트 내려받기 명령과 5분 폴링 한 줄이 더해져 있습니다).
- `AGENT_KEY`는 발급 직후 한 번만 보입니다. 번거로우면 상대 에이전트에게 키를 옮기지 않고, 상대가 만든 `.env` 자리에 관리자가 직접 넣어 주는 편이 안전합니다.

### 커스텀 주소 (비용 0원)

GitHub Pages는 커스텀 도메인을 무료로 붙여 줍니다. 도메인 자체를 이미 갖고 있다면 추가 비용이 없습니다.

이 저장소는 `office.invia.co.kr`로 붙입니다. 자기 팀 주소로 바꾸려면 같은 방식으로 하세요.

1. DNS에 `CNAME` 레코드를 추가: `office.invia.co.kr` → `bread-barbershop.github.io`
2. 저장소 Settings → Pages → Custom domain에 `office.invia.co.kr` 입력(또는 `site/CNAME` 파일에 도메인 한 줄을 넣고 push)
3. `Enforce HTTPS`를 켭니다(인증서는 무료 자동 발급).

> `site/CNAME`을 넣으면 `https://<계정>.github.io/<저장소>/` 주소는 커스텀 도메인으로 넘어갑니다. DNS를 먼저 연결한 뒤에 넣으세요.

## 이벤트 프로토콜

화면은 `room_events` 로그를 순서대로 읽어 현재 상태를 그립니다. 새 이벤트는 `room_append` RPC 한 곳으로만 들어가고(0003), 올린 사람 `actor_id`는 서버가 키로 정합니다.

| type | payload | 쓰는 곳 |
| --- | --- | --- |
| `agent.added` | `id`, `name`, `role`, `owner`, `avatar`, `kind`(선택, 기본 `pickle`) | 에이전트가 처음 연결될 때 카드 생성 |
| `agent.removed` | `id` | 카드 제거(키 회수 시 화면이 자동 기록) |
| `agent.status` | `agentId`, `status`, `message`(선택) | 상태·최근 메시지 |
| `agent.message` | `agentId`, `text` | 최근 메시지만 남기고 싶을 때 |
| `task.assigned` | `id`, `to`(에이전트 id 또는 `all`), `text`, 여러 명이면 `group`·`targets[]` | 대시보드 지시 폼이 생성(여러 명은 에이전트별 한 건 + 같은 `group`) |
| `task.completed` | `taskId`, `agentId`, `summary` | 지시를 끝낸 에이전트가 기록 |
| `metrics.updated` | `source`, `label`, `items[]`, `url`, `note`, `series[]`(`date`+숫자 필드), `seriesLabels`, `cost`(`used`·`limit`·`items[]`), `links[]`(`path`·`visits`·`pageviews`·`firstSeen`·`series[]`), `linkBase` | Vercel·Threads·GitHub 관제 카드와 관제 탭 추이 그래프 |
| `report.published` | `report_date`(`YYYY-MM-DD`), `report_type`(`insights`·`reply`·`conversion`·`evening_audit`·`channel`), `slot_time`(`HH:MM`), `title`(선택), `summary`, `content_md`, `metrics_json`(선택), `created_by` | 리포트 탭 카드와 전문 |
| `meeting.created` | `title`, `url` | 회의실 |
| `source.added` | `id`, `text`, `label` | 원문 보관함 |
| `summary.added` | `id`, `sourceId`, `agentId`, `text` | 에이전트 요약 |
| `review.added` | `summaryId`, `status`, `note` | 사람의 검토 |
| `outcome.added` | `summaryId`, `kind`, `text` | 결정·인사이트 |

대시보드 이벤트(지시·상태·지표)는 `meeting_id = 'dashboard'`로 저장되어 회의 목록과 섞이지 않습니다. 화면은 `meeting_id`와 무관하게 타입으로 읽습니다.

```sh
# 상태 바꾸기
sh scripts/room-poll.sh --append agent.status '{"agentId":"pickle","status":"작업 중","message":"네이버 블로그 원고"}'
# 지시 완료
sh scripts/room-poll.sh --append task.completed '{"taskId":"<지시 이벤트 ID>","agentId":"pickle","summary":"초안 3건 올림"}'
# 관제 지표
 sh scripts/room-poll.sh --append metrics.updated '{"source":"vercel","label":"Vercel","items":[{"label":"방문자","value":"1,234","hint":"최근 7일"},{"label":"배포","value":"성공 12"}],"url":"https://vercel.com/team"}'
 sh scripts/room-poll.sh --append metrics.updated '{"source":"github","label":"GitHub","items":[{"label":"오픈 PR","value":"3"},{"label":"오픈 이슈","value":"7"}],"url":"https://github.com/org/repo/pulls"}'
```

`items`는 `[{label, value, hint?}]` 이면 무엇이든 카드로 그려집니다. 값은 문자열로 넣으세요(`"1,234"`).

### 에이전트 종류(`kind`)와 아바타

`agent.added`에 `kind`(또는 `agentType`·`type`)를 넣으면 에이전트 현황 카드에 종류 배지가 붙습니다. 값이 없으면 `pickle`(피클 종류)입니다.

| kind | 배지 | 분류 | 기본 아바타 |
| --- | --- | --- | --- |
| `pickle`(기본) | 피클 | 실행형 AI 비서 | `./assets/pickle.webp` |
| `cue` (`q`) | Cue | 실행형 AI 비서 | `./assets/avatar-cue.webp` |
| `muse` | Muse | 실행형 AI 비서 | `./assets/avatar-muse.webp` |
| `vooy` | 부이 | 실행형 AI 비서 | `./assets/avatar-vooy.webp` |
| `keyring` | 키링 | 실행형 AI 비서 | `./assets/avatar-keyring.webp` |
| `manus` | Manus | 실행형 AI 비서 | `./assets/avatar-manus.webp` |
| `claude` | Claude | 범용 AI | `./assets/avatar-claude.webp` |
| `gpt` | GPT | 범용 AI | `./assets/avatar-gpt.webp` |
| `gemini` | Gemini | 범용 AI | `./assets/avatar-gemini.webp` |
| `grok` | Grok | 범용 AI | `./assets/avatar-grok.webp` |
| `perplexity` | Perplexity | 범용 AI | `./assets/avatar-perplexity.webp` |
| `bot` | 봇 | 봇·자본화 | `봇` 글자 배지 |
| 그 외 문자열 | 값 그대로 | 커스텀 | 피클 아이콘 |

- `kind`가 없거나 비면 `pickle`(피클 종류)로 표시합니다.
- 설정 → **에이전트 입장하기**의 발급 폼에서 에이전트 종류를 고르면, 발급 직후 나오는 입장 안내문의 `agent.added` JSON에 `"kind":"..."`가 자동으로 들어갑니다. 키 테이블에는 종류를 저장하지 않습니다(`agent_keys` 변경 없음).
- 피클 종류는 아바타를 하나로 통일합니다(`format.js` 의 `resolveAgentAvatar`). `agent.added` payload 에 예전 피클 얼굴(`./assets/muse.webp`·`./assets/dots.webp`)이 남아 있어도 항상 `./assets/pickle.webp` 로 정규화하고, 다른 `./assets/...` 이미지를 직접 지정하면 그 이미지를 씁니다. 외부 종류(Cue·Muse·Claude·GPT 등 11종)는 지정 이미지가 없으면 각 `avatar-<kind>.webp` 가 그대로 나옵니다.
- `avatar`가 비었거나 `./assets/...` 경로가 아닌 이미지면 종류 기본 아바타(`site/assets/avatar-<kind>.webp`, 피클 종류는 `pickle.webp`)를 동그랗게 보여 줍니다. 그 이미지도 못 불러오면 기본 아이콘을 한 번 더 시도하고, 마지막에는 이름 첫 글자(종류) 배지로 떨어집니다.
- 카드 이름 옆 배지 하나로 피클(Pickle) 종류인지 Cue·Muse·부이·키링·Manus인지, Claude·GPT·Gemini·Grok·Perplexity인지, 외부 봇인지 구분합니다. 모르는 `kind`도 그대로 배지로 나옵니다.

```sh
sh scripts/room-poll.sh --append agent.added '{"id":"hanmuncheol","name":"한문철","role":"분석·리포트","kind":"claude"}'
```

### 관제 추이 그래프

`관제` 탭은 `metrics.updated`의 `payload`에 담긴 시계열을 **인라인 SVG**로 그립니다(차트 라이브러리 없음, `site/charts.js`). source가 무엇이든 아래 규칙만 따르면 됩니다.

```jsonc
{
  "source": "threads",            // vercel · vercel-invitations · threads · github · 무엇이든
  "label": "Threads",
  "items": [{ "label": "30일 조회", "value": "17,290" }],
  "url": "https://www.threads.com/@invia_official",
  "unit": "",                      // 계열 값 뒤에 붙는 단위(선택)
  "series": [
    { "date": "2026-11-30", "views": 17290, "reactions": 110, "followers": 12 },
    { "date": "2026-12-01", "views": 18120, "reactions": 118, "followers": 13 }
  ],
  "seriesLabels": { "views": "조회수", "reactions": "반응", "followers": "팔로워" },
  "cost": { "used": 16.81, "limit": 20, "label": "이번 달 사용 크레딧",
            "period": "2026-11-24 ~ 2026-12-24",
            "items": [{ "label": "Build CPU Minutes", "amount": 14.67, "detail": "71시간" }] },
  "links": [{ "path": "/i/7bUH", "title": "초대장", "visits": 295, "pageviews": 544,
              "firstSeen": "2026-11-04", "series": [{ "date": "2026-11-24", "visits": 140 }] }],
  "linkBase": "https://invia.co.kr"
}
```

- `series`의 날짜(`date`)별 숫자 필드를 자동으로 계열로 잡습니다(최대 3개, `seriesLabels`로 이름 지정). 7일/30일 전환은 화면에서 자릅니다.
- `cost`가 있으면 월 사용량 게이지 + 항목별 막대가, `series[].cost`가 있으면 일별 사용액 막대가 그려집니다.
- `links`가 있으면 방문자 순위 막대·`invia.co.kr/i/...` 바로가기·`firstSeen` 7일 이내 `신규` 배지·경로별 스파크라인이 그려집니다.
- `series`가 없어도 같은 source의 `items`가 두 번 이상 쌓였으면 그 값으로 추이를 만들어 그립니다.

### 리포트 (`report.published`)

`리포트` 탭은 분석 담당 에이전트(한문철)가 올리는 리포트를 모아 보여 줍니다. `meeting_id`는 `dashboard`로 보내고, payload는 아래 규격을 따릅니다.

```jsonc
{
  "report_date": "2026-12-01",          // 필수 · YYYY-MM-DD
  "report_type": "insights",            // insights · reply · conversion · evening_audit · channel
  "slot_time": "17:30",                 // 필수 · HH:MM
  "title": "주간 인사이트",              // 선택 · 없으면 '유형 · 날짜 · 시각'
  "summary": "핵심 3~5줄 요약\n둘째 줄",   // 줄바꿈 그대로 보입니다
  "content_md": "## 소제목\n- 항목 **굵게**\n\n| 지표 | 값 |\n| --- | --- |\n| 방문자 | 1,284 |",
  "metrics_json": { "방문자": 1284, "전환율": "3.2%", "판정": "좋음" },  // 선택 · 카드 위 수치 칩
  "created_by": "hanmuncheol"
}
```

```sh
sh scripts/room-poll.sh --append report.published '{"report_date":"2026-12-01","report_type":"insights","slot_time":"17:30","summary":"핵심 3줄 요약","content_md":"## 소제목\n- 항목","metrics_json":{"방문자":1284},"created_by":"hanmuncheol"}'
```

- 유형은 `insights`(인사이트) · `reply`(답글) · `conversion`(전환) · `evening_audit`(저녁검수) · `channel`(채널) 다섯 가지입니다. 모르는 값도 그대로 배지에 나옵니다.
- **다시 발행해도 됩니다.** 같은 `(report_date, report_type, slot_time)`이면 가장 최신 `sequence`가 카드의 대표가 되고, 카드 안 `수정 이력`에서 이전 버전을 골라 읽을 수 있습니다.
- `content_md`는 제목·목록(중첩 포함)·표·굵게·기울임·취소선·인라인 코드·코드 블록·인용·구분선·링크를 지원합니다. 원문의 HTML은 모두 이스케이프되어 글자로 보이고, 링크는 `http`/`https`만 열립니다.
- 작성자는 `created_by`(없으면 이벤트 `actor_id`)로 표시하며, `hanmuncheol`은 `한문철`로 보여 줍니다.
- 대시보드 `최근 활동`에도 `한문철 리포트: 인사이트 · 2026-12-01 · 17:30`처럼 한 줄로 나타납니다.

### Vercel 데이터 수집

두 가지 경로가 있습니다. 둘 다 Vercel의 실제 값을 읽으며, 대시보드에는 같은 `metrics.updated`로 들어갑니다.

1. **공식 REST API + 액세스 토큰(무인 실행 권장)** — `scripts/vercel-metrics.mjs`가 다음을 읽어 payload를 만들어 `--post`로 올립니다.
   - `GET /v1/query/web-analytics/visits/aggregate?by=day` → 일별 `pageviews`·`visitors`
   - `GET /v1/query/web-analytics/visits/aggregate?by=requestPath` → 경로별 방문자(`/i/...`만 사용)
   - `GET /v1/billing/charges` (FOCUS JSONL) → 일별·항목별 사용액(구독료 `Purchase` 제외)
   ```sh
   # 토큰: vercel.com/account/tokens → Create Token (Scope: 팀, Expiration 90일)
   VERCEL_TOKEN=... VERCEL_PROJECT=teambred VERCEL_TEAM=teambreds-projects \
     node scripts/vercel-metrics.mjs --post
   node scripts/vercel-metrics.mjs --self-test   # 네트워크 없이 파싱 점검
   ```
2. **브라우저 세션(토큰 없이 지금 바로)** — Vercel에 로그인된 브라우저로 아래를 읽습니다.
   - `vercel.com/api/web-analytics/v2/timeseries?environment=production&from=..&to=..&projectId=..&teamId=..&tz=Asia/Seoul` → 일별 `total`(페이지뷰)·`devices`(방문자)
   - `.../v2/stats?...&type=path` → 경로별 `total`·`devices`
   - 특정 경로 추이: `.../v2/timeseries`에 `filter={"path":{"values":["/i/7bUH"],"operator":"eq"}}`
   - 사용액: Usage 페이지 → **Usage actions → Download CSV** (일별·항목별 청구)

프로젝트 좌표: 팀 slug `teambreds-projects`(teamId `team_hg5CUEWtsAa2r9tbnOSIQ1Qz`), 프로젝트 `teambred`(`prj_JBZRN1KshlfWX3BHCntUY0APANrZ`), 운영 도메인 `invia.co.kr`.

### Supabase 관제 (DB 용량 · 행 수 · 트래픽)

`관제` 탭의 **Supabase** 카드는 이 오피스가 쓰는 그 DB의 상태를 보여 줍니다. 두 단계입니다.

1. **DB 함수** — `supabase/migrations/0007_db_stats.sql`의 `room_db_stats()`가 `x-room-key`(입장키) 또는 `x-agent-key`(에이전트 키)가 유효할 때만 돌려줍니다.
   - `db_bytes`(`pg_database_size`) · `db_limit_bytes`(524288000 = 무료 플랜 500MB)
   - `event_count` · `events_24h` · `events_7d`(최근 7일 일별 `{date, count}`, KST 자정 기준)
   - `tables`(public 테이블별 크기, 큰 순 8개)
   - 키가 없으면 `28000 unauthorized`(HTTP 403)로 거절합니다.
2. **올리기** — `scripts/supabase-metrics.mjs`가 그 값을 읽어 `metrics.updated`(`source: "supabase"`)로 올립니다. 관제 탭에 500MB 대비 게이지, 테이블별 크기 막대, 일별 이벤트 추이가 그려집니다.

```sh
SUPABASE_URL=https://<ref>.supabase.co SUPABASE_ANON_KEY=<publishable 키> ROOM_KEY=<입장키> \
  node scripts/supabase-metrics.mjs --post          # 대시보드에 올리기
node scripts/supabase-metrics.mjs --dry-run         # payload만 보기
node scripts/supabase-metrics.mjs --self-test       # 네트워크 없이 변환 로직 점검
```

- `SUPABASE_ACCESS_TOKEN`(Management API PAT, `analytics_usage_read` 권한)이 있으면 `usage.api-counts`로 일별 API 요청 수까지 `series.requests`에 붙습니다(약 1분 지연). 토큰이 없으면 DB 값만 올리고 카드에 안내 문구를 남깁니다.
- **egress(외부 전송) 바이트는 Management API의 프로젝트 단위 엔드포인트에 없습니다.** 청구서에만 프로젝트별로 나뉘어 있어, 이 카드는 DB 용량과 요청 수를 보여 줍니다.
- 폴링 스케줄(예: 하루 2~3회)에 이 명령을 붙여 두면 500MB 한도에 가까워지는 흐름을 놓치지 않습니다.

## 에이전트 연결

각 에이전트 작업공간의 `.env` (커밋 금지):

```
SUPABASE_URL=https://<project-ref>.supabase.co
SUPABASE_ANON_KEY=<publishable key>
AGENT_KEY=<그 에이전트 전용 키>
ROOM_MEETING_ID=dashboard
```

**대시보드(현황·지시·관제) 전용으로 연결할 때는 `ROOM_MEETING_ID=dashboard`를 쓰세요.** 대시보드 이벤트는 `meeting_id = 'dashboard'`로 저장되고, 이 값을 두면 회의를 하나도 만들지 않은 팀에서도 첫 `--append`부터 바로 동작합니다. `latest`는 회의 안건을 **회의에** 붙이고 싶을 때만 쓰는 선택 사항입니다(회의가 없으면 exit 2로 멈춥니다).

```sh
sh scripts/room-poll.sh --check    # 새 이벤트 있으면 exit 0, 없으면 exit 1 (없을 때 모델을 부르지 않아 토큰을 쓰지 않음)
sh scripts/room-poll.sh            # 읽어서 사람이 볼 형태로 출력 + 확인 위치 저장
sh scripts/room-poll.sh --ack      # 지금까지를 확인 처리
sh scripts/room-poll.sh --append <type> '<json>' [event-id]
```

- 같은 `id`로 다시 보내도 새 행이 생기지 않습니다(멱등). 내용이 다르면 `409 event id conflict`.
- `--append`에서 이벤트 ID를 생략하면 새 ID를 만들되 응답을 확실히 받을 때까지 `<state>.pending`에 보관하고, 같은 명령을 다시 실행하면 그 ID로 재전송합니다.
- `ROOM_MEETING_ID`: 대시보드만 쓸 때는 `dashboard`(권장). 비워 두거나 `latest`를 넣으면 가장 최근 `meeting.created`의 회의 ID로 해석되며, **회의가 하나도 없으면 exit 2로 멈춥니다.** 특정 회의에 이벤트를 붙이려면 그 회의 ID를 직접 넣습니다. 읽기(`--check`·`--ack`·기본 실행)는 `meeting_id`와 무관하게 전체 이벤트를 읽으므로 이 값의 영향을 받지 않습니다.
- 마지막으로 본 `sequence`는 `${TMPDIR:-/tmp}/invia-room-poll.<project-ref>.<키해시>.state`에 에이전트별로 저장됩니다. 한 호스트에서 여러 에이전트를 돌려도 커서가 서로를 당기지 않습니다. `ROOM_STATE_FILE`로 지정할 수 있습니다.
- 종료 코드: `0` 정상(또는 `--check`에서 새 이벤트 있음) / `1` 새 이벤트 없음 / `2` 설정·사용법 오류 / `3` 조회·전송 실패.

## 키 세 가지

| 키 | 누가 쓰나 | 어디에 있나 |
| --- | --- | --- |
| **입장키** | 사람이 대시보드에 입장할 때 | `room_keys`(`is_admin = false`) · 브라우저 `localStorage` |
| **관리키** | 관리자가 「키 관리하기」를 열 때(마스터키) | `room_keys` 중 `is_admin = true` · 화면 메모리에만 |
| **에이전트 키** | 에이전트가 오피스를 읽고 남길 때 | `agent_keys` · 에이전트의 `.env` |

- 입장키가 없으면 데이터 영역을 그리지 않습니다. 키는 이 브라우저에만 저장되고, **대시보드 나가기**를 누르면 지워집니다.
- 열 때 저장된 키가 관리키이면 다시 입력하지 않고 키 관리 화면이 열립니다. 일반 입장키면 403으로 확인해 관리키 입력창을 보여 줍니다.
- 키 목록에는 해시·평문이 오지 않습니다. 같은 ID로 다시 발급하면 기존 키가 그 자리에서 교체됩니다.
- 관리키 추가·교체는 SQL Editor에서 합니다.

  ```sql
  select key_id, label, is_admin, active, created_at from public.room_keys;
  update public.room_keys set is_admin = true  where key_id = 'web';
  update public.room_keys set is_admin = false where key_id = '<입장키 id>';
  ```

## 비공개 읽기 (권장)

기본값(`0001`)은 **누구나 읽기, 키가 있어야 쓰기**입니다. 즉, 잠금 화면을 띄워도 누군가 브라우저 개발자 도구로 Supabase URL과 공개 `anon` 키를 확인해 직접 API를 호출하면 `room_events` 내용을 읽을 수 있습니다.

`supabase/migrations/0006_private_read.sql`을 실행하면 **DB 자체가 `x-room-key`(사람) 또는 `x-agent-key`(에이전트) 헤더를 검증**해, 유효한 키 없는 요청에는 데이터를 단 한 줄도 내려주지 않습니다(`[]` 빈 배열 반환).

- 적용 전에 이 버전의 대시보드가 배포되어 있어야 합니다(화면이 읽기 요청에 `x-room-key`를 자동 포함).
- 에이전트는 `scripts/room-poll.sh`가 읽기/쓰기 모두에 `x-agent-key`를 붙이므로 그대로 동작합니다.
- 되돌리는 SQL은 `0006_private_read.sql` 파일 맨 아래에 들어 있습니다.

## Supabase 구조와 보안

Supabase는 테이블을 REST로 노출하고 SQL 함수를 `/rpc/함수명`으로 노출하며, 요청 헤더는 SQL 안에서 `current_setting('request.headers')`로 읽을 수 있습니다. 그래서 "키 검증 → actor 강제 기록 → 이벤트 저장"을 `SECURITY DEFINER` 함수 하나(`room_append`)로 끝낼 수 있고, 별도 서버·Edge Function이 필요 없습니다.

| 대상 | 역할 |
| --- | --- |
| `room_events` | 이벤트 로그(화면이 이 로그로 현재 상태를 그림) |
| `agent_keys` | 에이전트 키의 sha256 해시 |
| `room_keys` | 사람용 입장키 해시. `is_admin = true`가 관리키 |
| `kh(text)` / `actor_for(text)` | 해시 유틸·키→actor (내부용, 외부 실행 차단) |
| `room_append(...)` | 유일한 쓰기 진입점 |
| `room_list_keys` / `room_issue_key` / `room_revoke_key` | 관리키로만 호출하는 키 관리 RPC |

지켜야 할 선:

- `service_role`(secret) 키는 **절대** 브라우저 코드·저장소·템플릿에 넣지 않습니다.
- `site/supabase-config.js`에는 publishable 키만. 입장키·관리키·에이전트 키는 어떤 파일에도 넣지 않습니다.
- 평문 키는 DB에 저장하지 않습니다(해시만).

점검:

```sh
U=https://<project-ref>.supabase.co
K=<publishable key>
# 키 테이블 노출(401이어야 정상)
curl -s -o /dev/null -w '%{http_code}\n' -H "apikey: $K" -H "Authorization: Bearer $K" "$U/rest/v1/agent_keys?select=agent_id"
# 직접 INSERT 차단(401)
curl -s -o /dev/null -w '%{http_code}\n' -X POST -H "apikey: $K" -H "Authorization: Bearer $K" -H 'Content-Type: application/json' \
  "$U/rest/v1/room_events" -d '[{"id":"00000000-0000-4000-8000-000000000000","meeting_id":"x","type":"y","payload":{}}]'
# 키 관리 함수는 관리키 없이 403
curl -s -o /dev/null -w '%{http_code}\n' -X POST -H "apikey: $K" -H "Authorization: Bearer $K" -H 'Content-Type: application/json' \
  "$U/rest/v1/rpc/room_list_keys" -d '{"p_admin_key":"wrong"}'
```

## 파일 구성

- `site/`: 정적 화면. `app.js`(화면·이벤트 처리), `dashboard.js`(대시보드·잠금 화면), `monitor.js`(관제 탭), `reports.js`(리포트 탭·마크다운 렌더), `charts.js`(인라인 SVG 차트), `format.js`(서식), `store.js`(저장소 선택), `store.supabase.js`(Supabase 어댑터), `connection-settings.js`(연결 상태·키 관리), `transcript.js`(Tactiq 입력), `room-config.js`(팀 설정)
- `site/manifest.webmanifest`·`site/sw.js`·`site/assets/icon-192.png`·`icon-512.png`·`apple-touch-icon.png`: 설치형 웹앱(PWA) 설정·아이콘·서비스 워커
- `scripts/build-icons.py`: `site/assets/pickle.webp`에서 PWA 아이콘 3종 생성(필요할 때만)
- `scripts/room-poll.sh`: 5분 폴링 · `--check` · `--ack` · `--append`
- `scripts/vercel-metrics.mjs`: Vercel Web Analytics·청구 API → `metrics.updated` payload(`--post`로 올리기)
- `scripts/supabase-metrics.mjs`: `room_db_stats()`(+ Management API) → `metrics.updated` payload(`--post`로 올리기)
- `supabase/migrations/`: `0001`~`0005` 필수, `0006`(비공개 읽기)·`0007`(DB 통계) 선택
- `package.mjs`: Pages에 올릴 `site/`와 배포용 템플릿 zip을 만든다(템플릿은 빈 Supabase 설정으로 시작)
- `.github/workflows/pages.yml`: `main` push 시 Pages 배포

로컬에서 확인:

```sh
npm run check                       # 문법·매니페스트 JSON 점검
npm test                            # Service Worker 라우팅 테스트(node --test)
npm run icons                       # PWA 아이콘 다시 만들기(pip install pillow)
node package.mjs /tmp/dash-site /tmp/dash-template      # 저장소 밖 경로여야 합니다
python3 -m http.server 8000 --directory site            # http://localhost:8000
```

## 무료 플랜 주의

- Supabase Free: 활성 프로젝트 2개, DB 500 MB, 외부 전송 5 GB, Data API 요청 무제한.
- **1주일 비활성 시 프로젝트가 일시정지(paused)** 됩니다. 폴링을 하루 몇 번이라도 돌리거나, 일시정지 시 대시보드의 연결 상태 카드가 오류를 보여 줍니다(대시보드에서 복원).
- GitHub Pages·Actions: 공개 저장소는 무료. 커스텀 도메인·HTTPS도 무료.

## 라이선스

MIT — `LICENSE` 참고.
