// 서버 쪽 Sentry 시작점 (server 런타임). instrumentation.ts 가 불러온다
import * as Sentry from "@sentry/nextjs";
import { SENTRY_DSN, sentryOptions } from "./sentry.shared";

if (SENTRY_DSN) Sentry.init(sentryOptions);
