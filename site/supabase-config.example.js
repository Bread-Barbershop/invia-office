/**
 * 템플릿용 빈 설정 예시입니다. 복사해서 `supabase-config.js` 로 이름만 바꿔 쓰세요.
 * (이 예시 파일은 커밋해도 됩니다)
 *
 * url     : Supabase 대시보드 → Project Settings → API 의 Project URL
 * key     : 같은 화면의 publishable(anon) 키. 공개 저장소에 실려도 되는 키이며,
 *           실제 방어는 DB의 RLS·함수 권한이 한다.
 * 입장키  : 이 페이지에서 "기록을 남길 사람"이 한 번 입력하는 키.
 *           저장소에 넣지 말고 브라우저 localStorage 등에 보관한다(README 참고).
 */
export const supabaseConfig = {
  url: 'https://<project-ref>.supabase.co',
  key: '<publishable-or-anon-key>',
};
