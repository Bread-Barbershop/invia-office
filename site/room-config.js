// 공개 파일입니다. 비밀 키나 개인 정보를 넣지 마세요.
// 팀에 맞게 이름·피클 목록·상태·관제 항목을 바꾸세요. 이 파일 하나로 화면이 바뀝니다.
export const roomConfig = {
  name: 'INVIA 피클 대시보드',
  tagline: 'AI 피클 팀의 현황·지시·관제를 한 화면에서',
  hero: './assets/room.webp',

  // 화면에 늘 보여 줄 피클입니다. 실제 피클이 agent.added 이벤트로 입장하면
  // 같은 id 의 값이 이벤트 내용으로 바뀌고, 이벤트로만 입장한 피클도 함께 보입니다.
  agents: [
    {
      id: 'pickle',
      name: '이명박',
      role: '총괄·매니저',
      owner: '',
      avatar: './assets/pickle.webp',
    },
    {
      id: 'instapickle',
      name: '프리지아',
      role: '홍보·마케팅',
      owner: '',
      avatar: './assets/muse.webp',
    },
    {
      id: 'ganu3',
      name: '가누3호',
      role: '개발·QA',
      owner: '',
      avatar: './assets/dots.webp',
    },
    {
      id: 'hanmuncheol',
      name: '한문철',
      role: '분석·리포트',
      kind: 'claude',
      owner: '',
      avatar: '',
    },
  ],

  // 피클 카드에서 고를 수 있는 상태. 앞의 두 개가 기본(대기/작업 중)입니다.
  statuses: ['대기', '작업 중', '막힘', '완료'],

  // 관제 카드 순서. metrics.updated 의 source 값과 맞춥니다.
  metricSources: [
    { id: 'vercel', label: 'Vercel' },
    { id: 'vercel-invitations', label: '초대장 링크' },
    { id: 'threads', label: 'Threads' },
    { id: 'github', label: 'GitHub' },
  ],
};
