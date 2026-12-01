// 공개 파일입니다. 비밀 키나 개인 정보를 넣지 마세요.
// 팀에 맞게 이름·에이전트 목록·관제 항목을 바꾸세요. 이 파일 하나로 화면이 바뀝니다.
export const roomConfig = {
  name: 'INVIA 오피스',
  tagline: 'AI 에이전트 팀의 현황 · 지시 · 관제를 한 화면에서',
  hero: './assets/room.webp',

  // 화면에 늘 보여 줄 에이전트입니다. 실제 에이전트가 agent.added 이벤트로 입장하면
  // 같은 id 의 값이 이벤트 내용으로 바뀌고, 이벤트로만 입장한 에이전트도 함께 보입니다.
  // 여기에 avatar 를 지정해 두면 이벤트의 아바타보다 이 값이 우선합니다(팀 로스터의 얼굴 고정).
  agents: [
    {
      id: 'pickle',
      name: '이명박',
      role: '총괄·매니저',
      owner: '',
      avatar: './assets/pickle-leader.webp',
    },
    {
      id: 'instapickle',
      name: '프리지아',
      role: '홍보·마케팅',
      owner: '',
      avatar: './assets/pickle-flower.webp',
    },
    {
      id: 'ganu3',
      name: '머스크',
      role: '개발·QA',
      owner: '',
      avatar: './assets/pickle-clover.webp',
    },
    {
      id: 'hanmuncheol',
      name: '한문철',
      role: '분석·리포트',
      owner: '',
      avatar: './assets/pickle-analyst.webp',
    },
  ],

  // 관제 카드 순서. metrics.updated 의 source 값과 맞춥니다.
  metricSources: [
    { id: 'vercel', label: 'Vercel' },
    { id: 'vercel-invitations', label: '초대장 링크' },
    { id: 'threads', label: 'Threads' },
    { id: 'github', label: 'GitHub' },
    { id: 'supabase', label: 'Supabase' },
  ],
};
