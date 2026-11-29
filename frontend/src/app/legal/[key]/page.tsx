// 이용약관·개인정보처리방침 공개 페이지 (/legal/terms, /legal/privacy). 로그인 없이 볼 수 있다
// 본문은 백엔드 한 곳에 있다 (GET /legal/{key}). 서버에서 서버로 읽어 그린다
import Link from "next/link";
import { notFound } from "next/navigation";

export const dynamic = "force-dynamic";

type Block = { type: "paragraph" | "list" | "table"; text?: string | null; items?: string[] | null; header?: string[] | null; rows?: string[][] | null };
type LegalDocument = {
  key: string;
  title: string;
  version: string;
  effective_date: string;
  is_draft: boolean;
  sections: { heading: string | null; blocks: Block[] }[];
};

const OTHER: Record<string, { href: string; label: string }> = {
  terms: { href: "/legal/privacy", label: "개인정보처리방침" },
  privacy: { href: "/legal/terms", label: "이용약관" },
};

async function fetchDocument(key: string): Promise<LegalDocument | null | "error"> {
  const base = process.env.API_BASE_URL;
  if (!base) return "error";
  try {
    const res = await fetch(`${base.replace(/\/$/, "")}/legal/${encodeURIComponent(key)}`, { cache: "no-store" });
    if (res.status === 404) return null;
    if (!res.ok) return "error";
    return (await res.json()) as LegalDocument;
  } catch {
    return "error";
  }
}

function BlockView({ block }: { block: Block }) {
  if (block.type === "list") {
    return (
      <ul className="list-disc space-y-1.5 pl-5 text-[15px] leading-7 text-gray-700">
        {(block.items ?? []).map((item, i) => <li key={i}>{item}</li>)}
      </ul>
    );
  }
  if (block.type === "table") {
    return (
      <div className="overflow-x-auto rounded-lg border border-gray-200">
        <table className="w-full text-left text-sm">
          <thead className="bg-gray-50 text-gray-600">
            <tr>{(block.header ?? []).map((h, i) => <th key={i} className="px-3 py-2 font-medium">{h}</th>)}</tr>
          </thead>
          <tbody className="divide-y divide-gray-100 text-gray-700">
            {(block.rows ?? []).map((row, r) => (
              <tr key={r}>{row.map((cell, c) => <td key={c} className="px-3 py-2 align-top leading-6">{cell}</td>)}</tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  }
  return <p className="text-[15px] leading-7 text-gray-700">{block.text}</p>;
}

export default async function LegalPage({ params }: { params: Promise<{ key: string }> }) {
  const { key } = await params;
  const doc = await fetchDocument(key);
  if (doc === null) notFound();

  return (
    <main className="min-h-screen bg-white">
      <div className="mx-auto max-w-3xl px-5 py-10">
        {doc === "error" ? (
          <p className="text-sm text-gray-600">문서를 불러오지 못했습니다. 잠시 후 다시 열어 주세요.</p>
        ) : (
          <>
            <h1 className="text-2xl font-bold text-gray-900">{doc.title}</h1>
            <p className="mt-2 text-sm text-gray-500">시행일 {doc.effective_date} · 버전 {doc.version}</p>
            {doc.is_draft && (
              <p className="mt-4 rounded-lg bg-amber-50 px-4 py-3 text-sm text-amber-800">
                초안입니다. 운영자 정보와 시행일이 정해지면 확정됩니다.
              </p>
            )}
            <div className="mt-8 space-y-8">
              {doc.sections.map((section, i) => (
                <section key={i} className="space-y-3">
                  {section.heading && <h2 className="text-lg font-semibold text-gray-900">{section.heading}</h2>}
                  {section.blocks.map((block, j) => <BlockView key={j} block={block} />)}
                </section>
              ))}
            </div>
          </>
        )}
        <div className="mt-12 flex gap-4 border-t border-gray-100 pt-6 text-sm text-gray-500">
          {OTHER[key] && <Link href={OTHER[key].href} className="underline underline-offset-2 hover:text-gray-700">{OTHER[key].label}</Link>}
          <Link href="/login" className="underline underline-offset-2 hover:text-gray-700">로그인 화면으로</Link>
        </div>
      </div>
    </main>
  );
}
