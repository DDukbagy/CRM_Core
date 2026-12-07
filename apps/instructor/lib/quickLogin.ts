// 빠른 로그인: 개발·데모에서 인증 메일 없이 정해 둔 테스트 계정으로 들어간다
// 화면에는 아무것도 보이지 않는다. 로그인 화면의 이메일 칸에 정해 둔 코드를 넣으면 그 계정으로 들어간다
// 환경변수 EXPO_PUBLIC_QUICK_LOGINS 가 있을 때만 동작한다. 운영 배포에는 이 값을 넣지 않는다
//   형식: "코드|이메일|비밀번호" 를 ; 로 이어 쓴다. 예) demo-c1|c1@example.com|비밀번호;demo-c2|c2@example.com|비밀번호
// 이 값은 앱 묶음에 그대로 들어가 누구나 볼 수 있다. 공개해도 되는 테스트·데모 계정만 넣는다
// 서버의 인증 규칙은 그대로다: 이미 있는 계정에 그 계정의 비밀번호로 로그인하는 것뿐이다
export interface QuickLogin { code: string; email: string; password: string }

export function quickLogins(): QuickLogin[] {
  const env = String(process.env.EXPO_PUBLIC_APP_ENV ?? "").toLowerCase();
  if (env === "prod" || env === "production") return [];  // 실수로 운영에 값이 들어가도 쓰지 않는다
  // 자동 생성되는 환경변수 타입이 없는 환경(CI)에서도 타입이 정해지도록 문자열로 받아 둔다
  const raw: string = String(process.env.EXPO_PUBLIC_QUICK_LOGINS ?? "");
  return raw
    .split(";")
    .map((item: string): string[] => item.split("|").map((part: string) => part.trim()))
    .filter((parts: string[]) => parts.length === 3 && parts.every(Boolean))
    .map(([code, email, password]: string[]): QuickLogin => ({ code, email, password }));
}

/** 이메일 칸에 넣은 글자가 빠른 로그인 코드면 그 계정을 돌려준다 (대소문자는 구분하지 않는다) */
export function findQuickLogin(input: string): QuickLogin | null {
  const typed = input.trim().toLowerCase();
  return typed ? quickLogins().find(q => q.code.toLowerCase() === typed) ?? null : null;
}
