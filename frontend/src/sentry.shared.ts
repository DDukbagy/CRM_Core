// Sentry 공통 설정: 브라우저·서버·엣지 세 곳의 init 이 같이 쓴다
// DSN 이 없으면(로컬 기본) 아무것도 보내지 않는다
import type { BrowserOptions } from "@sentry/nextjs";

export const SENTRY_DSN = process.env.NEXT_PUBLIC_SENTRY_DSN;

export const sentryOptions = {
  dsn: SENTRY_DSN,
  environment: process.env.NEXT_PUBLIC_APP_ENV ?? "development",
  // 개발에서는 전부, 그 밖에는 10% 만 추적한다
  tracesSampleRate: process.env.NODE_ENV === "development" ? 1.0 : 0.1,
  // 회원 정보가 딸려 가지 않게 자동 수집을 끈다 (개인정보처리방침: 이름·이메일은 보내지 않음)
  // 요청 본문에는 고객 이름·연락처가, 쿠키에는 로그인 토큰이 들어 있다
  dataCollection: {
    userInfo: false,
    cookies: false,
    httpHeaders: false,
    httpBodies: [],
    urlQueryParams: false,
    stackFrameVariables: false,
  },
} satisfies BrowserOptions;
