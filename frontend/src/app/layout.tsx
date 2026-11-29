// 루트 레이아웃
import type { Metadata } from "next";
import { Noto_Sans_KR } from "next/font/google";
import "./globals.css";

// 글꼴: Noto Sans KR (빌드할 때 받아서 이 사이트에서 직접 내려준다. 다른 사이트에서 불러오지 않는다)
const noto = Noto_Sans_KR({ weight: ["400", "500", "700"], subsets: ["latin"], variable: "--font-noto", display: "swap" });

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
    <html lang="ko" className={noto.variable}>
      <body className="font-sans">{children}</body>
    </html>
  );
}
