/**
 * INVIA 피클 대시보드의 Supabase 연결 설정입니다. 공개 파일입니다.
 *
 * 넣어도 되는 것: Project URL 과 publishable(anon) 키.
 *   publishable 키는 공개되어도 되며, 실제 방어는 DB의 RLS·함수 권한이 합니다.
 * 넣으면 안 되는 것: service_role(secret) 키, 에이전트 키, 입장키.
 *   입장키는 저장소가 아니라 이 페이지에서 한 번 입력해 브라우저 localStorage 에 둡니다.
 *
 * 다른 팀은 `supabase-config.example.js` 를 복사해 자기 프로젝트 값으로 채우면 됩니다.
 * url·key 를 비우면 화면은 메모리 모드로 동작합니다.
 */
export const supabaseConfig = {
  url: 'https://jmufshxzngqbclgxitds.supabase.co',
  key: 'sb_publishable_4QSy-GtJDNrRS7gIqL0cHA_AYU9k3eV',
};
