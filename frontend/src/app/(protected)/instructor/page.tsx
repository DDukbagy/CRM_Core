"use client";
// 강사 웹 처리함: 왼쪽에 처리할 신청(예약 신청·취소 신청), 오른쪽에 고른 신청의 상세와 처리, 아래에 오늘 예약(완료·노쇼)

import React, { useEffect, useState, useCallback } from "react";
import { api, apiErrorMessage } from "@/lib/axios";
import DashboardLayout, { type SidebarItem } from "@/components/layout/DashboardLayout";
import Link from "next/link";
import { Loader2 } from "lucide-react";
import { toLocalDateStr } from "@/lib/date";

export const instructorNav: SidebarItem[] = [
  { name: "처리함", href: "/instructor", iconKey: "dashboard" },
  { name: "고객 관리", href: "/instructor/customers", iconKey: "users" },
  { name: "스케줄", href: "/instructor/schedule", iconKey: "calendar" },
  { name: "게시물", href: "/instructor/posts", iconKey: "filetext" },
  { name: "레슨노트", href: "/instructor/notes", iconKey: "notebook" },
  { name: "매출", href: "/instructor/revenue", iconKey: "trending" },
  { name: "매출 분석", href: "/instructor/insights", iconKey: "chart" },
  { name: "프로모션", href: "/instructor/promotions", iconKey: "megaphone" },
  { name: "내 정보", href: "/instructor/profile", iconKey: "user" },
];

type Stats = {
  customer_count: number;
  booking_counts: { requested: number; confirmed: number; total: number; completed: number };
  attendance_rate: number | null;
};

type Booking = {
  id: number;
  when: string;
  topic: string | null;
  status: string;
  description: string | null;
  cancel_reason: string | null;
  time_slot_ids: number[];    // 이 레슨이 차지하는 슬롯 (예약 1건 = 레슨 1회)
  start_time: string | null;  // 첫 슬롯의 시작 ~ 마지막 슬롯의 끝
  end_time: string | null;
  guest_id: string;
};


const LESSON_TYPES = ["드라이버", "아이언샷", "어프로치", "퍼팅", "벙커샷", "코스레슨", "체력훈련", "기타"];
const DECLINE_REASONS = ["일정 불가", "해당 시간 마감", "레슨 종류 불일치", "기타"];

const WEEKDAYS = ["일", "월", "화", "수", "목", "금", "토"];
type Filter = "ALL" | "REQUESTED" | "CANCEL_REQUESTED";
const KIND: Record<string, { label: string; cls: string }> = {
  REQUESTED: { label: "예약 신청", cls: "text-amber-800" },
  CANCEL_REQUESTED: { label: "취소 신청", cls: "text-red-700" },
};
const TODAY_STATUS: Record<string, string> = {
  REQUESTED: "신청 중", CONFIRMED: "확정", COMPLETED: "완료", NO_SHOW: "노쇼", CANCEL_REQUESTED: "취소 신청 중",
};

// "12월 1일 (화)"
function dayLine(when: string) {
  const [, m, d] = when.split("-").map(Number);
  return `${m}월 ${d}일 (${WEEKDAYS[new Date(when + "T00:00:00").getDay()]})`;
}

export default function InstructorDashboard() {
  const [stats, setStats] = useState<Stats | null>(null);
  const [manageBookings, setManageBookings] = useState<Booking[]>([]);
  const [todayBookings, setTodayBookings] = useState<Booking[]>([]);
  const [customerMap, setCustomerMap] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [me, setMe] = useState<{ display_name: string } | null>(null);

  const [filter, setFilter] = useState<Filter>("ALL");
  const [selectedId, setSelectedId] = useState<number | null>(null);
  // 예약 확정: 수업 내용 / 거절: 사유 (거절을 누르면 사유 고르기가 열린다)
  const [topic, setTopic] = useState("");
  const [topicCustom, setTopicCustom] = useState("");
  const [declining, setDeclining] = useState(false);
  const [reason, setReason] = useState("");
  const [reasonCustom, setReasonCustom] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const today = toLocalDateStr();
  const futureEnd = (() => { const d = new Date(); d.setDate(d.getDate() + 30); return toLocalDateStr(d); })();
  const wideStart = (() => { const d = new Date(); d.setDate(d.getDate() - 90); return toLocalDateStr(d); })();

  const load = useCallback(async () => {
    try {
      const [statsRes, meRes, todayRes, futureRes, pastRes, usersRes] = await Promise.allSettled([
        api.get("/instructors/me/stats"),
        api.get("/users/me"),
        api.get(`/calendars/me/bookings?start=${today}&end=${today}`),
        api.get(`/calendars/me/bookings?start=${today}&end=${futureEnd}`),
        api.get(`/calendars/me/bookings?start=${wideStart}&end=${today}`),
        api.get("/users?limit=200"),
      ]);

      if (statsRes.status === "fulfilled") setStats(statsRes.value.data);
      if (meRes.status === "fulfilled") setMe(meRes.value.data);

      if (todayRes.status === "fulfilled") {
        const list: Booking[] = Array.isArray(todayRes.value.data) ? todayRes.value.data : [];
        setTodayBookings(
          list.filter(b => b.status !== "CANCELLED").sort((a, b) => (a.start_time ?? "").localeCompare(b.start_time ?? "")),
        );
      }

      const future: Booking[] = futureRes.status === "fulfilled" && Array.isArray(futureRes.value.data) ? futureRes.value.data : [];
      const past: Booking[] = pastRes.status === "fulfilled" && Array.isArray(pastRes.value.data) ? pastRes.value.data : [];
      const seen = new Set<number>();
      const manageable = [...future, ...past].filter(b => {
        if (seen.has(b.id)) return false;
        seen.add(b.id);
        return b.status === "REQUESTED" || b.status === "CANCEL_REQUESTED";
      });
      // 수업 날짜가 가까운 것부터 (먼저 답해야 하는 순서)
      manageable.sort((a, b) => a.when.localeCompare(b.when) || (a.start_time ?? "").localeCompare(b.start_time ?? "") || a.id - b.id);
      setManageBookings(manageable);

      if (usersRes.status === "fulfilled") {
        const items = usersRes.value.data?.items ?? [];
        const map: Record<string, string> = {};
        items.forEach((u: { id: string; display_name: string }) => { map[u.id] = u.display_name; });
        setCustomerMap(map);
      }
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  }, [today, futureEnd, wideStart]);

  useEffect(() => { load(); }, [load]);

  const shown = manageBookings.filter(b => filter === "ALL" || b.status === filter);
  const selected = shown.find(b => b.id === selectedId) ?? shown[0] ?? null;

  function pick(b: Booking) {
    setSelectedId(b.id); setTopic(""); setTopicCustom(""); setDeclining(false); setReason(""); setReasonCustom(""); setError(null);
  }

  // 처리 하나를 보내고 목록을 다시 읽는다. 서버가 거부하면 그 이유를 보여 준다
  async function act(path: string, body: object | undefined, fallback: string) {
    setBusy(true); setError(null);
    try {
      await api.patch(path, body);
      setTopic(""); setTopicCustom(""); setDeclining(false); setReason(""); setReasonCustom("");
      await load();
    } catch (e) { setError(apiErrorMessage(e, fallback)); } finally { setBusy(false); }
  }
  const base = (b: Booking) => `/calendars/me/bookings/${b.id}`;
  const confirmBooking = (b: Booking) =>
    act(`${base(b)}/confirm`, { topic: topic === "기타" ? (topicCustom.trim() || "기타") : topic }, "확정하지 못했습니다.");
  const declineBooking = (b: Booking) =>
    act(`${base(b)}/decline`, { reason: reason === "기타" ? (reasonCustom.trim() || "기타") : reason }, "거절하지 못했습니다.");
  function finishLesson(b: Booking, action: "complete" | "no-show") {
    const name = customerMap[b.guest_id] ?? "고객";
    const message = action === "complete"
      ? `${name}님의 레슨을 완료 처리하고 수강권 1회를 차감합니다.`
      : `${name}님을 노쇼로 처리합니다. 수강권 1회가 차감됩니다.`;
    if (window.confirm(message)) act(`${base(b)}/${action}`, undefined, "처리하지 못했습니다.");
  }

  const userLabel = { name: me?.display_name ?? "강사님", role: stats ? `담당 고객 ${stats.customer_count}명` : "Instructor" };

  if (loading) {
    return (
      <DashboardLayout navItems={instructorNav} headerFallback="처리함" userLabel={userLabel}>
        <div className="flex items-center justify-center h-64">
          <Loader2 className="animate-spin text-gray-400" size={28} />
        </div>
      </DashboardLayout>
    );
  }

  const guestName = (guestId: string) => customerMap[guestId] ?? "알 수 없음";
  const lessonTime = (b: Booking) =>
    b.start_time && b.end_time ? `${b.start_time.slice(0, 5)} ~ ${b.end_time.slice(0, 5)}` : "";
  const count = (f: Filter) => manageBookings.filter(b => f === "ALL" || b.status === f).length;
  // 다음 레슨: 오늘의 확정 예약 중 아직 끝나지 않은 가장 이른 것
  const nowTime = new Date().toTimeString().slice(0, 8);
  const nextLesson = todayBookings.find(b => b.status === "CONFIRMED" && (b.end_time ?? "24") > nowTime) ?? null;

  const chip = (on: boolean) =>
    `h-10 rounded-full border px-4 text-sm transition-colors ${on ? "border-ink bg-lime font-medium text-ink" : "border-gray-300 bg-white text-ink hover:bg-gray-50"}`;
  const primaryBtn = "h-12 flex-1 rounded-lg bg-ink px-6 text-sm font-medium text-white transition-colors hover:bg-gray-700 disabled:opacity-40";
  const quietBtn = "h-12 rounded-lg border border-gray-300 bg-white px-6 text-sm text-ink transition-colors hover:bg-gray-50 disabled:opacity-40";

  return (
    <DashboardLayout navItems={instructorNav} headerFallback="처리함" userLabel={userLabel}>
      <div className="mx-auto max-w-[1400px] space-y-8">
        {/* 머리: 지금 처리할 것과 걸러 보기 */}
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h2 className="text-3xl font-bold tracking-tight text-ink">
              {manageBookings.length > 0 ? `처리할 신청 ${manageBookings.length}건` : "처리할 신청이 없습니다"}
            </h2>
            <p className="mt-2 text-sm text-gray-600">
              수업 날짜가 가까운 신청부터 보여 드립니다
              {stats && ` · 확정 예약 ${stats.booking_counts.confirmed}건 · 완료한 레슨 ${stats.booking_counts.completed}건`}
            </p>
          </div>
          <div className="flex gap-2">
            {([["ALL", "전체"], ["REQUESTED", "예약 신청"], ["CANCEL_REQUESTED", "취소 신청"]] as [Filter, string][]).map(([f, label]) => (
              <button
                key={f}
                onClick={() => { setFilter(f); setSelectedId(null); }}
                className={`h-10 rounded-full border px-4 text-sm tabular-nums transition-colors ${filter === f ? "border-ink bg-ink font-medium text-white" : "border-gray-300 bg-white text-ink hover:bg-gray-50"}`}
              >
                {label} {count(f)}
              </button>
            ))}
          </div>
        </div>

        {error && <div className="rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>}

        {shown.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-gray-300 py-16 text-center text-sm text-gray-500">
            {manageBookings.length === 0 ? "새 신청이 들어오면 여기에 나타납니다" : "이 조건에 맞는 신청이 없습니다"}
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-[320px_1fr]">
            {/* 신청 목록 */}
            <ul className="space-y-2">
              {shown.map(b => {
                const on = selected?.id === b.id;
                return (
                  <li key={b.id}>
                    <button
                      onClick={() => pick(b)}
                      aria-current={on}
                      className={`w-full rounded-2xl border bg-white p-4 text-left transition-colors ${on ? "border-2 border-ink bg-gray-50 p-[15px]" : "border-gray-200 hover:border-gray-300"}`}
                    >
                      <p className="text-base font-medium text-ink">{guestName(b.guest_id)}</p>
                      <p className="mt-1 text-sm tabular-nums text-ink">{dayLine(b.when)} {b.start_time?.slice(0, 5)}</p>
                      <p className={`mt-1 text-xs font-medium ${KIND[b.status].cls}`}>{KIND[b.status].label}</p>
                    </button>
                  </li>
                );
              })}
            </ul>

            {/* 고른 신청의 상세와 처리 */}
            {selected && (
              <section className="rounded-2xl border border-gray-200 bg-white p-6">
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <p className={`text-xs font-medium ${KIND[selected.status].cls}`}>{KIND[selected.status].label}</p>
                    <h3 className="mt-1 text-2xl font-bold tracking-tight text-ink">{guestName(selected.guest_id)}</h3>
                  </div>
                  <Link href={`/customer/${selected.guest_id}`} className="text-sm text-ink underline underline-offset-4 hover:text-gray-600">
                    고객 정보 보기
                  </Link>
                </div>

                <dl className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-3">
                  <div>
                    <dt className="text-xs text-gray-600">{selected.status === "REQUESTED" ? "희망 일시" : "예약 일시"}</dt>
                    <dd className="mt-1 text-sm tabular-nums text-ink">{dayLine(selected.when)} {lessonTime(selected)}</dd>
                  </div>
                  {selected.topic && (
                    <div>
                      <dt className="text-xs text-gray-600">수업 내용</dt>
                      <dd className="mt-1 text-sm text-ink">{selected.topic}</dd>
                    </div>
                  )}
                </dl>

                <p className="mt-6 text-xs text-gray-600">{selected.status === "REQUESTED" ? "고객 메모" : "취소 사유"}</p>
                <p className="mt-2 rounded-xl bg-gray-50 px-4 py-3 text-sm text-ink">
                  {(selected.status === "REQUESTED" ? selected.description : selected.cancel_reason) || "적은 내용이 없습니다"}
                </p>

                {selected.status === "REQUESTED" ? (
                  declining ? (
                    <>
                      <p className="mt-6 text-xs text-gray-600">거절 사유 (고객에게 전달됩니다)</p>
                      <div className="mt-2 flex flex-wrap gap-2">
                        {DECLINE_REASONS.map(r => <button key={r} onClick={() => setReason(r)} className={chip(reason === r)}>{r}</button>)}
                      </div>
                      {reason === "기타" && (
                        <input value={reasonCustom} onChange={e => setReasonCustom(e.target.value)} placeholder="사유를 적어 주세요" maxLength={300}
                          className="mt-3 h-11 w-full rounded-lg border border-gray-300 px-3 text-sm outline-none focus:border-ink" />
                      )}
                      <div className="mt-6 flex gap-2">
                        <button onClick={() => declineBooking(selected)} disabled={!reason || busy} className={primaryBtn}>{busy ? "처리 중..." : "신청 거절"}</button>
                        <button onClick={() => { setDeclining(false); setReason(""); }} disabled={busy} className={quietBtn}>돌아가기</button>
                      </div>
                    </>
                  ) : (
                    <>
                      <p className="mt-6 text-xs text-gray-600">수업 내용 (확정할 때 기록됩니다)</p>
                      <div className="mt-2 flex flex-wrap gap-2">
                        {LESSON_TYPES.map(t => <button key={t} onClick={() => setTopic(t)} className={chip(topic === t)}>{t}</button>)}
                      </div>
                      {topic === "기타" && (
                        <input value={topicCustom} onChange={e => setTopicCustom(e.target.value)} placeholder="수업 내용을 적어 주세요" maxLength={200}
                          className="mt-3 h-11 w-full rounded-lg border border-gray-300 px-3 text-sm outline-none focus:border-ink" />
                      )}
                      <div className="mt-6 flex gap-2">
                        <button onClick={() => confirmBooking(selected)} disabled={!topic || busy} className={primaryBtn}>
                          {busy ? "처리 중..." : topic ? `${topic === "기타" ? (topicCustom.trim() || "기타") : topic}(으)로 예약 확정` : "수업 내용을 고르면 확정할 수 있습니다"}
                        </button>
                        <button onClick={() => setDeclining(true)} disabled={busy} className={quietBtn}>거절</button>
                      </div>
                    </>
                  )
                ) : (
                  <div className="mt-6 flex gap-2">
                    <button onClick={() => act(`${base(selected)}/approve-cancel`, undefined, "처리하지 못했습니다.")} disabled={busy} className={primaryBtn}>
                      {busy ? "처리 중..." : "취소 승인"}
                    </button>
                    <button onClick={() => act(`${base(selected)}/reject-cancel`, undefined, "처리하지 못했습니다.")} disabled={busy} className={quietBtn}>예약 유지</button>
                  </div>
                )}
              </section>
            )}
          </div>
        )}

        {/* 오늘 예약: 다음 레슨은 어둡게, 확정된 레슨은 여기서 완료·노쇼 */}
        <section>
          <h3 className="text-base font-medium text-ink">오늘 예약 <span className="tabular-nums">{todayBookings.length}</span>건</h3>
          {todayBookings.length === 0 ? (
            <div className="mt-3 rounded-2xl border border-dashed border-gray-300 py-10 text-center text-sm text-gray-500">오늘 예약이 없습니다</div>
          ) : (
            <ul className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
              {todayBookings.map(b => {
                const next = nextLesson?.id === b.id;
                const done = b.status === "COMPLETED" || b.status === "NO_SHOW";
                return (
                  <li key={b.id} className={`rounded-2xl p-4 ${next ? "bg-ink text-white" : done ? "bg-gray-50 text-gray-600" : "border border-gray-200 bg-white text-ink"}`}>
                    <p className={`text-xs tabular-nums ${next ? "font-medium text-lime" : "text-gray-600"}`}>
                      {b.start_time?.slice(0, 5)} · {next ? "다음 레슨" : TODAY_STATUS[b.status] ?? b.status}
                    </p>
                    <p className="mt-1 text-base font-medium">{guestName(b.guest_id)}</p>
                    <p className={`text-sm ${next ? "text-gray-300" : "text-gray-600"}`}>{b.topic ?? "레슨"}</p>
                    {b.status === "CONFIRMED" && (
                      <div className="mt-3 flex gap-2">
                        <button onClick={() => finishLesson(b, "complete")} disabled={busy}
                          className={`h-9 rounded-lg px-4 text-sm font-medium disabled:opacity-40 ${next ? "bg-lime text-ink" : "bg-ink text-white"}`}>완료</button>
                        <button onClick={() => finishLesson(b, "no-show")} disabled={busy}
                          className={`h-9 rounded-lg border px-4 text-sm disabled:opacity-40 ${next ? "border-gray-500 text-white" : "border-gray-300 text-ink"}`}>노쇼</button>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>
    </DashboardLayout>
  );
}
