// 브라우저 쪽 Sentry 시작점 (Next.js 가 자동으로 불러온다)
// 화면 녹화(Session Replay)는 넣지 않았다: 고객 이름·연락처가 화면에 그대로 나오는 관리 화면이다
import * as Sentry from "@sentry/nextjs";
import { SENTRY_DSN, sentryOptions } from "./sentry.shared";

if (SENTRY_DSN) Sentry.init(sentryOptions);

export const onRouterTransitionStart = Sentry.captureRouterTransitionStart;
