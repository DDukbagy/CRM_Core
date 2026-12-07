// 루트 레이아웃
import type { Metadata } from "next";
// 글꼴: Noto Sans KR. 글꼴 파일이 패키지에 들어 있어 빌드할 때 다른 사이트에서 받아 오지 않고, 이 사이트에서 직접 내려준다
import "@fontsource/noto-sans-kr/400.css";
import "@fontsource/noto-sans-kr/500.css";
import "@fontsource/noto-sans-kr/700.css";
import "./globals.css";


/**
 * Root Layout
 * - Next App Router가 내부 _not-found 트리를 만들 때도 반드시 참조됩니다.
 */
export const metadata: Metadata = {
  title: "CRM",
  description: "CRM Admin/Instructor",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="ko">
      <body className="font-sans">{children}</body>
    </html>
  );
}
