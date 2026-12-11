// 루트 레이아웃까지 깨졌을 때의 마지막 오류 화면. 오류를 Sentry 로 보낸다
"use client";

import * as Sentry from "@sentry/nextjs";
import { useEffect } from "react";

export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    Sentry.captureException(error);
  }, [error]);

  return (
    <html lang="ko">
      <body style={{ fontFamily: "sans-serif", padding: 32 }}>
        <h2>오류가 발생했습니다.</h2>
        <p>잠시 후 다시 시도해 주세요.</p>
        <button onClick={reset}>다시 시도</button>
      </body>
    </html>
  );
}
