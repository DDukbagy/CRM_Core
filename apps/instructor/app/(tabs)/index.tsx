// 홈 탭: 통계, 레슨 신청 처리, 완료할 레슨(일괄 완료), 오늘 예약
import { useCallback, useState } from "react";
import { Ionicons } from "@expo/vector-icons";
import {
  View, Text, ScrollView, Pressable, Modal, TextInput,
  RefreshControl, StyleSheet, ActivityIndicator,
} from "react-native";
import { useFocusEffect, useRouter } from "expo-router";
import { apiFetch } from "@/lib/api";
import type { InstructorStats, BookingRead, UsersListResponse, BulkCompleteItem, BulkCompleteResponse } from "@/types/api";
import { toLocalDateStr } from "@/lib/bookingUtils";
import { lessonLine } from "@/lib/lessonText";

const STATUS_COLOR: Record<string, string> = {
  REQUESTED: "#8a4200", CONFIRMED: "#55605a", COMPLETED: "#111715",
  CANCELLED: "#6b7872", NO_SHOW: "#a32116",
};
const STATUS_LABEL: Record<string, string> = {
  REQUESTED: "대기", CONFIRMED: "확정", COMPLETED: "완료", CANCELLED: "취소", NO_SHOW: "노쇼",
};
const AVATAR_COLORS = ["#55605a", "#55605a", "#55605a", "#8a4200", "#55605a", "#111715", "#a32116"];

const LESSON_TYPES = ["드라이버", "아이언샷", "어프로치", "퍼팅", "벙커샷", "코스레슨", "체력훈련", "기타"];
const DECLINE_REASONS = ["일정 불가", "해당 시간 마감", "레슨 종류 불일치", "기타"];

function Avatar({ name, size = 44 }: { name: string; size?: number }) {
  const initial = name ? name.charAt(0) : "?";
  const bg = AVATAR_COLORS[name.charCodeAt(0) % AVATAR_COLORS.length];
  return (
    <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: bg, alignItems: "center", justifyContent: "center" }}>
      <Text style={{ color: "#fff", fontSize: size * 0.42, fontFamily: "NotoSansKR_700Bold" }}>{initial}</Text>
    </View>
  );
}

// 드롭다운 스타일 옵션 선택 모달
function PickerModal({
  visible, title, options, selected, onSelect, customValue, onCustomChange, onConfirm, onCancel, confirmLabel, confirmColor,
}: {
  visible: boolean; title: string; options: string[]; selected: string;
  onSelect: (v: string) => void;
  customValue: string; onCustomChange: (v: string) => void;
  onConfirm: () => void; onCancel: () => void;
  confirmLabel: string; confirmColor: string;
}) {
  return (
    <Modal visible={visible} transparent animationType="fade">
      <View style={pm.backdrop}>
        <View style={pm.sheet}>
          <Text style={pm.title}>{title}</Text>
          {options.map(opt => (
            <Pressable key={opt} style={[pm.option, selected === opt && pm.optionOn]} onPress={() => onSelect(opt)}>
              <View style={[pm.radio, selected === opt && pm.radioOn]} />
              <Text style={[pm.optTxt, selected === opt && pm.optTxtOn]}>{opt}</Text>
            </Pressable>
          ))}
          {selected === "기타" && (
            <TextInput
              style={pm.customInput}
              placeholder="직접 입력..."
              value={customValue}
              onChangeText={onCustomChange}
            />
          )}
          <View style={pm.btnRow}>
            <Pressable style={[pm.btn, pm.cancelBtn]} onPress={onCancel}>
              <Text style={pm.cancelTxt}>취소</Text>
            </Pressable>
            <Pressable
              style={[pm.btn, { backgroundColor: confirmColor }, !selected && pm.btnDisabled]}
              onPress={onConfirm}
              disabled={!selected}
            >
              <Text style={pm.confirmTxt}>{confirmLabel}</Text>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const MANAGE_LIMIT = 5;
const BULK_LIMIT = 50; // 일괄 완료 한 요청에 담을 수 있는 예약 수 (서버 제한과 같다)

// 예약을 고객별로 묶는다 (확인 창·결과 창에서 고객이 섞이지 않게)
function byCustomer<T>(items: T[], guestOf: (item: T) => string): { guestId: string; items: T[] }[] {
  const groups: { guestId: string; items: T[] }[] = [];
  for (const item of items) {
    const guestId = guestOf(item);
    const group = groups.find(g => g.guestId === guestId);
    if (group) group.items.push(item);
    else groups.push({ guestId, items: [item] });
  }
  return groups;
}

export default function DashboardScreen() {
  const router = useRouter();
  const [stats, setStats] = useState<InstructorStats | null>(null);
  const [todayBookings, setTodayBookings] = useState<BookingRead[]>([]);
  const [manageBookings, setManageBookings] = useState<BookingRead[]>([]); // REQUESTED + CANCEL_REQUESTED
  const [manageFilter, setManageFilter] = useState<"ALL" | "REQUESTED" | "CANCEL_REQUESTED">("ALL");
  const [customerMap, setCustomerMap] = useState<Record<string, string>>({});
  const [refreshing, setRefreshing] = useState(false);
  const [manageModalVisible, setManageModalVisible] = useState(false);

  // 확정 모달
  const [confirmTarget, setConfirmTarget] = useState<{ id: number; name: string } | null>(null);
  const [selectedTopic, setSelectedTopic] = useState("");
  const [customTopic, setCustomTopic] = useState("");
  const [confirmLoading, setConfirmLoading] = useState(false);

  // 거절 모달
  const [declineTarget, setDeclineTarget] = useState<{ id: number; name: string } | null>(null);
  const [selectedReason, setSelectedReason] = useState("");
  const [customReason, setCustomReason] = useState("");
  const [declineLoading, setDeclineLoading] = useState(false);

  // 완료/노쇼 모달 (기존 단순 confirm)
  const [simpleTarget, setSimpleTarget] = useState<{ id: number; action: "complete" | "no-show"; label: string } | null>(null);
  const [simpleLoading, setSimpleLoading] = useState(false);

  // 완료할 레슨: 오늘까지의 확정 예약 (밀린 것 포함). 골라서 한 번에 완료한다
  const [dueBookings, setDueBookings] = useState<BookingRead[]>([]);
  const [dueSelected, setDueSelected] = useState<Set<number>>(new Set());
  const [bulkConfirmVisible, setBulkConfirmVisible] = useState(false);
  const [bulkLoading, setBulkLoading] = useState(false);
  const [bulkResult, setBulkResult] = useState<{ completed: number; failed: { booking: BookingRead; message: string }[] } | null>(null);

  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [cancelModalTarget, setCancelModalTarget] = useState<BookingRead | null>(null);
  const [cancelActionLoading, setCancelActionLoading] = useState(false);

  const today = toLocalDateStr();
  const futureEnd = (() => { const d = new Date(); d.setDate(d.getDate() + 30); return toLocalDateStr(d); })();
  // 취소 신청은 과거 기간 것도 있을 수 있으므로 넓게 조회
  const wideStart = (() => { const d = new Date(); d.setDate(d.getDate() - 90); return toLocalDateStr(d); })();

  const load = useCallback(async () => {
    try {
      const [stRes, todayRes, futureRes, pastRes, cuRes] = await Promise.allSettled([
        apiFetch<InstructorStats>("/instructors/me/stats"),
        apiFetch<BookingRead[]>(`/calendars/me/bookings?start=${today}&end=${today}`),
        apiFetch<BookingRead[]>(`/calendars/me/bookings?start=${today}&end=${futureEnd}`),
        apiFetch<BookingRead[]>(`/calendars/me/bookings?start=${wideStart}&end=${today}`),
        apiFetch<UsersListResponse>("/users?limit=200"),
      ]);
      if (stRes.status === "fulfilled") setStats(stRes.value);
      if (todayRes.status === "fulfilled") {
        setTodayBookings((Array.isArray(todayRes.value) ? todayRes.value : []).filter(b => b.status !== "CANCELLED" && b.status !== "CANCEL_REQUESTED"));
      }
      // 신청 관리: 미래 REQUESTED + 과거·미래 CANCEL_REQUESTED
      const futureList = futureRes.status === "fulfilled" ? (Array.isArray(futureRes.value) ? futureRes.value : []) : [];
      const pastList = pastRes.status === "fulfilled" ? (Array.isArray(pastRes.value) ? pastRes.value : []) : [];
      const combined = [...futureList, ...pastList];
      const seen = new Set<number>();
      const manageable = combined.filter(b => {
        if (seen.has(b.id)) return false;
        seen.add(b.id);
        return b.status === "REQUESTED" || b.status === "CANCEL_REQUESTED";
      });
      // CANCEL_REQUESTED 우선, 그 다음 REQUESTED, 최신순
      manageable.sort((a, b) => {
        if (a.status === b.status) return b.id - a.id;
        return a.status === "CANCEL_REQUESTED" ? -1 : 1;
      });
      setManageBookings(manageable);
      // 완료할 레슨: 오늘까지의 확정 예약, 날짜가 빠른 순
      const due = pastList
        .filter(b => b.status === "CONFIRMED" && b.when <= today)
        .sort((a, b) => a.when.localeCompare(b.when) || (a.start_time ?? "").localeCompare(b.start_time ?? ""));
      setDueBookings(due);
      setDueSelected(prev => new Set(due.filter(b => prev.has(b.id)).map(b => b.id)));
      if (cuRes.status === "fulfilled") {
        const items = Array.isArray(cuRes.value?.items) ? cuRes.value.items : [];
        const map: Record<string, string> = {};
        items.forEach(u => { if (u?.id) map[u.id] = u.display_name ?? "알 수 없음"; });
        setCustomerMap(map);
      }
    } catch (e) {
      console.error("대시보드 로드 실패:", e);
    }
  }, [today]);

  // 다른 탭에서 돌아올 때도 다시 읽는다 (레슨노트 탭에서 노트를 저장하면 그 레슨이 완료되어 목록이 바뀐다)
  useFocusEffect(useCallback(() => { load(); }, [load]));
  const onRefresh = async () => { setRefreshing(true); await load(); setRefreshing(false); };

  async function doConfirm() {
    if (!confirmTarget || !selectedTopic) return;
    const topic = selectedTopic === "기타" ? (customTopic.trim() || "기타") : selectedTopic;
    setConfirmLoading(true);
    try {
      await apiFetch(`/calendars/me/bookings/${confirmTarget.id}/confirm`, { method: "PATCH", body: { topic } });
      setConfirmTarget(null); setSelectedTopic(""); setCustomTopic("");
      await load();
    } catch (e) { setErrorMsg(e instanceof Error ? e.message : "처리 실패"); setConfirmTarget(null); }
    finally { setConfirmLoading(false); }
  }

  async function doDecline() {
    if (!declineTarget || !selectedReason) return;
    const reason = selectedReason === "기타" ? (customReason.trim() || "기타") : selectedReason;
    setDeclineLoading(true);
    try {
      await apiFetch(`/calendars/me/bookings/${declineTarget.id}/decline`, { method: "PATCH", body: { reason } });
      setDeclineTarget(null); setSelectedReason(""); setCustomReason("");
      await load();
    } catch (e) { setErrorMsg(e instanceof Error ? e.message : "처리 실패"); setDeclineTarget(null); }
    finally { setDeclineLoading(false); }
  }

  async function doCancelModal(action: "approve-cancel" | "reject-cancel") {
    if (!cancelModalTarget) return;
    setCancelActionLoading(true);
    try {
      await apiFetch(`/calendars/me/bookings/${cancelModalTarget.id}/${action}`, { method: "PATCH" });
      setCancelModalTarget(null);
      await load();
    } catch (e) {
      setErrorMsg(e instanceof Error ? e.message : "처리 실패");
      setCancelModalTarget(null);
    } finally {
      setCancelActionLoading(false);
    }
  }

  async function doSimple() {
    if (!simpleTarget) return;
    setSimpleLoading(true);
    try {
      await apiFetch(`/calendars/me/bookings/${simpleTarget.id}/${simpleTarget.action}`, { method: "PATCH" });
      setSimpleTarget(null);
      await load();
    } catch (e) { setErrorMsg(e instanceof Error ? e.message : "처리 실패"); setSimpleTarget(null); }
    finally { setSimpleLoading(false); }
  }

  function toggleDue(id: number) {
    setDueSelected(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  }

  // 일괄 완료: 요청 하나로 보내고(많으면 50건씩) 건별 결과를 받는다. 안 된 건은 이유와 함께 결과 창에 보여 준다
  async function doBulkComplete() {
    const ids = dueBookings.filter(b => dueSelected.has(b.id)).map(b => b.id);
    if (ids.length === 0) return;
    setBulkLoading(true);
    try {
      const results: BulkCompleteItem[] = [];
      for (let i = 0; i < ids.length; i += BULK_LIMIT) {
        const res = await apiFetch<BulkCompleteResponse>("/calendars/me/bookings/complete", {
          method: "POST", body: { booking_ids: ids.slice(i, i + BULK_LIMIT) },
        });
        results.push(...res.results);
      }
      const byId = new Map(dueBookings.map(b => [b.id, b]));
      setBulkResult({
        completed: results.filter(r => r.ok).length,
        failed: results.filter(r => !r.ok && byId.has(r.booking_id))
          .map(r => ({ booking: byId.get(r.booking_id) as BookingRead, message: r.message ?? "처리되지 않았습니다." })),
      });
      setDueSelected(new Set());
    } catch (e) {
      setErrorMsg(e instanceof Error ? e.message : "처리 실패");
    } finally {
      setBulkConfirmVisible(false);
      setBulkLoading(false);
      await load();
    }
  }

  const activeToday = todayBookings.filter(b => b.status !== "CANCELLED");
  const shownManage = manageBookings.filter(b => manageFilter === "ALL" || b.status === manageFilter);
  // 다음 레슨: 오늘의 확정 예약 중 아직 끝나지 않은 가장 이른 것
  const nowTime = new Date().toTimeString().slice(0, 8);
  const nextLessonId = [...activeToday]
    .sort((a, b) => (a.start_time ?? "").localeCompare(b.start_time ?? ""))
    .find(b => b.status === "CONFIRMED" && (b.end_time ?? "24") > nowTime)?.id ?? null;
  const dueChosen = dueBookings.filter(b => dueSelected.has(b.id));
  const dueAllSelected = dueBookings.length > 0 && dueChosen.length === dueBookings.length;
  const nameOf = (guestId: string) => customerMap[guestId] ?? "알 수 없음";

  return (
    <View style={{ flex: 1 }}>
      <ScrollView style={s.container} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}>
        {/* 머리: 오늘 날짜와 지금 처리할 것 */}
        <Text style={s.dateLine}>{todayLine()}</Text>
        <Text style={s.heading}>
          {manageBookings.length > 0 ? `처리할 신청 ${manageBookings.length}건` : "처리할 신청이 없습니다"}
        </Text>

        {stats && (
          <View style={s.statsRow}>
            <StatBox label="오늘 레슨" value={String(activeToday.length)} highlight />
            <StatBox label="확정 예약" value={String(stats.booking_counts.confirmed)} />
            <StatBox label="담당 고객" value={String(stats.customer_count)} last />
          </View>
        )}

        {/* 신청 관리 */}
        <>
          <View style={s.filterHeader}>
            <Text style={s.sectionTitle}>신청</Text>
            <View style={s.filterRow}>
              {([["ALL", "전체"], ["REQUESTED", "예약"], ["CANCEL_REQUESTED", "취소"]] as const).map(([f, label]) => {
                const n = f === "ALL" ? manageBookings.length : manageBookings.filter(b => b.status === f).length;
                return (
                  <Pressable key={f} onPress={() => setManageFilter(f)} hitSlop={8} style={[s.filterTab, manageFilter === f && s.filterTabOn]}>
                    <Text style={[s.filterTxt, manageFilter === f && s.filterTxtOn]}>{f === "ALL" ? label : `${label} ${n}`}</Text>
                  </Pressable>
                );
              })}
            </View>
          </View>
          {manageBookings.length === 0 ? (
            <View style={s.emptyBox}><Text style={s.emptyText}>신청 내역 없음</Text></View>
          ) : (
            <><View style={s.listCard}>
              {shownManage.slice(0, MANAGE_LIMIT).map((b, i) => {
                const isCancelReq = b.status === "CANCEL_REQUESTED";
                return (
                  <Pressable key={b.id} style={[s.listRow, i > 0 && s.listRowLine]} onPress={() => router.push(`/request/${b.id}` as never)}>
                    <View style={{ flex: 1 }}>
                      <Text style={s.listName}>{customerMap[b.guest_id] ?? "알 수 없음"}</Text>
                      <Text style={s.listMeta}>{lessonLine(b)}</Text>
                    </View>
                    <View style={[s.kindBadge, isCancelReq && s.kindBadgeCancel]}>
                      <Text style={[s.kindBadgeTxt, isCancelReq && s.kindBadgeTxtCancel]}>{isCancelReq ? "취소 신청" : "예약 신청"}</Text>
                    </View>
                    <Ionicons name="chevron-forward" size={18} color="#55605a" />
                  </Pressable>
                );
              })}
              {shownManage.length === 0 && <Text style={s.listEmpty}>이 조건에 맞는 신청이 없습니다</Text>}
            </View>
            {manageBookings.length > MANAGE_LIMIT && (
              <Pressable style={s.moreBtn} onPress={() => setManageModalVisible(true)}>
                <Text style={s.moreBtnTxt}>신청 관리 전체보기 ({manageBookings.length}건) →</Text>
              </Pressable>
            )}</>
          )}
        </>

        {/* 완료할 레슨: 오늘까지의 확정 예약을 골라 한 번에 완료 */}
        <SectionHeader title="완료할 레슨" count={dueBookings.length} color="#111715" bg="#eef1ee" />
        {dueBookings.length === 0 ? (
          <View style={s.emptyBox}><Text style={s.emptyText}>완료할 레슨이 없습니다.</Text></View>
        ) : (
          <View style={bk.box}>
            <Pressable style={bk.allRow} onPress={() => setDueSelected(dueAllSelected ? new Set() : new Set(dueBookings.map(b => b.id)))}>
              <View style={[bk.check, dueAllSelected && bk.checkOn]}>{dueAllSelected && <Text style={bk.checkTxt}>✓</Text>}</View>
              <Text style={bk.allTxt}>전체 선택</Text>
            </Pressable>
            {dueBookings.map(b => {
              const on = dueSelected.has(b.id);
              return (
                <Pressable key={b.id} style={[bk.row, on && bk.rowOn]} onPress={() => toggleDue(b.id)}>
                  <View style={[bk.check, on && bk.checkOn]}>{on && <Text style={bk.checkTxt}>✓</Text>}</View>
                  <View style={{ flex: 1 }}>
                    <Text style={bk.name}>{nameOf(b.guest_id)}</Text>
                    <Text style={bk.when}>{lessonLine(b)}{b.topic ? ` · ${b.topic}` : ""}</Text>
                  </View>
                  {/* 레슨노트를 쓰면서 완료: 노트가 저장되면 이 레슨이 완료·차감된다 */}
                  <Pressable style={bk.noteBtn} onPress={() => router.push({ pathname: "/(tabs)/notes", params: { booking_id: String(b.id) } })}>
                    <Text style={bk.noteBtnTxt}>노트 작성</Text>
                  </Pressable>
                </Pressable>
              );
            })}
            <Pressable
              style={[bk.submit, dueChosen.length === 0 && bk.submitOff]}
              disabled={dueChosen.length === 0}
              onPress={() => setBulkConfirmVisible(true)}
            >
              <Text style={bk.submitTxt}>선택 완료{dueChosen.length > 0 ? ` (${dueChosen.length})` : ""}</Text>
            </Pressable>
          </View>
        )}

        {/* 오늘 예약 */}
        <View style={s.filterHeader}>
          <Text style={s.sectionTitle}>오늘 레슨 {activeToday.length}</Text>
          <Pressable onPress={() => router.push("/today" as never)} hitSlop={8}><Text style={s.linkTxt}>전체 일정</Text></Pressable>
        </View>
        {activeToday.length === 0 ? (
          <View style={s.emptyBox}><Text style={s.emptyText}>오늘 예약이 없습니다.</Text></View>
        ) : (
          <View style={s.listCard}>
            {[...activeToday].sort((x, y) => (x.start_time ?? "").localeCompare(y.start_time ?? "")).map((b, i) => {
              const done = b.status === "COMPLETED" || b.status === "NO_SHOW";
              return (
                <Pressable key={b.id} style={[s.todayRow, i > 0 && s.listRowLine]} onPress={() => router.push("/today" as never)}>
                  <Text style={[s.todayTime, done && s.todayDone]}>{b.start_time?.slice(0, 5) ?? ""}</Text>
                  <Text style={[s.todayName, done && s.todayDone]} numberOfLines={1}>
                    {customerMap[b.guest_id] ?? "알 수 없음"}<Text style={s.todayTopic}> · {b.topic ?? "레슨"}</Text>
                  </Text>
                  {nextLessonId === b.id
                    ? <View style={s.nextBadge}><Text style={s.nextBadgeTxt}>다음</Text></View>
                    : <Text style={s.todayStatus}>{STATUS_LABEL[b.status] ?? b.status}</Text>}
                </Pressable>
              );
            })}
          </View>
        )}

        <View style={{ height: 40 }} />
      </ScrollView>

      {/* 확정 모달 - 수업 내용 선택 */}
      <PickerModal
        visible={confirmTarget !== null}
        title={`${confirmTarget?.name ?? ""} — 수업 내용 선택`}
        options={LESSON_TYPES}
        selected={selectedTopic}
        onSelect={setSelectedTopic}
        customValue={customTopic}
        onCustomChange={setCustomTopic}
        onConfirm={doConfirm}
        onCancel={() => setConfirmTarget(null)}
        confirmLabel={confirmLoading ? "처리 중..." : "확정"}
        confirmColor="#55605a"
      />

      {/* 거절 모달 - 사유 선택 */}
      <PickerModal
        visible={declineTarget !== null}
        title={`${declineTarget?.name ?? ""} — 거절 사유`}
        options={DECLINE_REASONS}
        selected={selectedReason}
        onSelect={setSelectedReason}
        customValue={customReason}
        onCustomChange={setCustomReason}
        onConfirm={doDecline}
        onCancel={() => setDeclineTarget(null)}
        confirmLabel={declineLoading ? "처리 중..." : "거절 확정"}
        confirmColor="#a32116"
      />

      {/* 완료/노쇼 단순 확인 모달 */}
      <Modal visible={simpleTarget !== null} transparent animationType="fade">
        <View style={cm.backdrop}>
          <View style={cm.sheet}>
            <Text style={cm.title}>{simpleTarget?.label}</Text>
            <Text style={cm.body}>진행하시겠습니까?</Text>
            <View style={cm.btnRow}>
              <Pressable style={[cm.btn, cm.cancelBtn]} onPress={() => setSimpleTarget(null)} disabled={simpleLoading}>
                <Text style={cm.cancelTxt}>취소</Text>
              </Pressable>
              <Pressable style={[cm.btn, cm.okBtn]} onPress={doSimple} disabled={simpleLoading}>
                {simpleLoading ? <ActivityIndicator color="#fff" size="small" /> : <Text style={cm.okTxt}>확인</Text>}
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>

      {/* 일괄 완료 확인: 고객별로 나눠 보여 준다 */}
      <Modal visible={bulkConfirmVisible} transparent animationType="fade">
        <View style={cm.backdrop}>
          <View style={bk.sheet}>
            <Text style={cm.title}>레슨 완료 처리</Text>
            <ScrollView style={{ maxHeight: 360 }}>
              {byCustomer(dueChosen, b => b.guest_id).map(g => (
                <View key={g.guestId} style={bk.group}>
                  <View style={bk.groupHead}>
                    <Text style={bk.groupName}>{nameOf(g.guestId)}</Text>
                    <Text style={bk.groupCount}>{g.items.length}건 · {g.items.length}회 차감</Text>
                  </View>
                  {g.items.map(b => (
                    <Text key={b.id} style={bk.groupLine}>{lessonLine(b)}{b.topic ? ` · ${b.topic}` : ""}</Text>
                  ))}
                </View>
              ))}
            </ScrollView>
            <Text style={bk.total}>
              합계 {byCustomer(dueChosen, b => b.guest_id).length}명 · {dueChosen.length}건 · {dueChosen.length}회 차감
            </Text>
            <View style={cm.btnRow}>
              <Pressable style={[cm.btn, cm.cancelBtn]} onPress={() => setBulkConfirmVisible(false)} disabled={bulkLoading}>
                <Text style={cm.cancelTxt}>취소</Text>
              </Pressable>
              <Pressable style={[cm.btn, { backgroundColor: "#111715" }]} onPress={doBulkComplete} disabled={bulkLoading}>
                {bulkLoading ? <ActivityIndicator color="#fff" size="small" /> : <Text style={cm.okTxt}>완료 처리</Text>}
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>

      {/* 일괄 완료 결과: 안 된 건은 고객별로 이유와 함께 */}
      <Modal visible={bulkResult !== null} transparent animationType="fade">
        <View style={cm.backdrop}>
          <View style={bk.sheet}>
            <Text style={cm.title}>완료 처리 결과</Text>
            <Text style={cm.body}>
              {bulkResult?.completed ?? 0}건 완료{bulkResult && bulkResult.failed.length > 0 ? ` · ${bulkResult.failed.length}건은 처리되지 않았습니다` : ""}
            </Text>
            {bulkResult && bulkResult.failed.length > 0 && (
              <ScrollView style={{ maxHeight: 300 }}>
                {byCustomer(bulkResult.failed, f => f.booking.guest_id).map(g => (
                  <View key={g.guestId} style={[bk.group, bk.groupFailed]}>
                    <Text style={bk.groupName}>{nameOf(g.guestId)}</Text>
                    {g.items.map(f => (
                      <View key={f.booking.id}>
                        <Text style={bk.groupLine}>{lessonLine(f.booking)}</Text>
                        <Text style={bk.failReason}>{f.message}</Text>
                      </View>
                    ))}
                  </View>
                ))}
              </ScrollView>
            )}
            <Pressable style={[cm.btn, cm.okBtn, { flex: 0 }]} onPress={() => setBulkResult(null)}>
              <Text style={cm.okTxt}>확인</Text>
            </Pressable>
          </View>
        </View>
      </Modal>

      {/* 신청 관리 전체 모달 */}
      <Modal visible={manageModalVisible} animationType="slide" presentationStyle="pageSheet">
        <View style={{ flex: 1, backgroundColor: "#f4f6f4" }}>
          <View style={mm.header}>
            <Text style={mm.title}>신청 관리</Text>
            <Pressable onPress={() => setManageModalVisible(false)} style={mm.closeBtn}>
              <Text style={mm.closeTxt}>✕</Text>
            </Pressable>
          </View>
          <ScrollView contentContainerStyle={{ paddingBottom: 40 }}>
            {manageBookings.map(b => {
              const name = customerMap[b.guest_id] ?? "알 수 없음";
              const isCancelReq = b.status === "CANCEL_REQUESTED";
              return (
                <Pressable key={b.id} style={[s.pendingCard, isCancelReq && s.cancelReqCard]} onPress={isCancelReq ? () => { setManageModalVisible(false); setTimeout(() => setCancelModalTarget(b), 300); } : undefined}>
                  {isCancelReq && (
                    <View style={s.cancelReqBanner}>
                      <Text style={s.cancelReqBannerTxt}>취소 신청 — 탭하여 처리</Text>
                    </View>
                  )}
                  <View style={s.pendingRow}>
                    <View style={s.pendingLeft}>
                      <Text style={s.pendingName}>{name}</Text>
                      <Text style={s.pendingDate}>{b.when}</Text>
                      {b.description ? (
                        <Text style={s.pendingMemo} numberOfLines={2}>{b.description}</Text>
                      ) : null}
                      {isCancelReq && b.cancel_reason ? (
                        <Text style={s.cancelReasonTxt} numberOfLines={1}>사유: {b.cancel_reason}</Text>
                      ) : null}
                    </View>
                    <View style={s.pendingBtns}>
                      {isCancelReq ? (
                        <Text style={s.cancelDetailHint}>자세히{"\n"}보기 →</Text>
                      ) : (
                        <>
                          {b.when > today && (
                            <Pressable style={s.squareConfirm} onPress={() => { setSelectedTopic(""); setCustomTopic(""); setConfirmTarget({ id: b.id, name }); }}>
                              <Text style={s.squareConfirmTxt}>수락</Text>
                            </Pressable>
                          )}
                          <Pressable style={s.squareDecline} onPress={() => { setSelectedReason(""); setCustomReason(""); setDeclineTarget({ id: b.id, name }); }}>
                            <Text style={s.squareDeclineTxt}>거절</Text>
                          </Pressable>
                        </>
                      )}
                    </View>
                  </View>
                </Pressable>
              );
            })}
            {manageBookings.length === 0 && (
              <View style={s.emptyBox}><Text style={s.emptyText}>처리할 신청이 없습니다.</Text></View>
            )}
          </ScrollView>
        </View>
      </Modal>

      {/* 취소 신청 처리 모달 */}
      <Modal visible={cancelModalTarget !== null} transparent animationType="fade">
        <Pressable style={cancelSt.backdrop} onPress={() => setCancelModalTarget(null)}>
          <Pressable style={cancelSt.sheet} onPress={() => {}}>
            <Text style={cancelSt.title}>취소 신청 확인</Text>
            <View style={cancelSt.row}>
              <Text style={cancelSt.label}>고객</Text>
              <Text style={cancelSt.value}>{customerMap[cancelModalTarget?.guest_id ?? ""] ?? "알 수 없음"}</Text>
            </View>
            <View style={cancelSt.row}>
              <Text style={cancelSt.label}>날짜</Text>
              <Text style={cancelSt.value}>{cancelModalTarget?.when}</Text>
            </View>
            {cancelModalTarget?.start_time && cancelModalTarget.end_time && (
              <View style={cancelSt.row}>
                <Text style={cancelSt.label}>시간</Text>
                <Text style={cancelSt.value}>
                  {cancelModalTarget.start_time.slice(0, 5)} ~ {cancelModalTarget.end_time.slice(0, 5)}
                </Text>
              </View>
            )}
            <View style={cancelSt.reasonBox}>
              <Text style={cancelSt.reasonLabel}>취소 사유</Text>
              <Text style={cancelSt.reasonText}>{cancelModalTarget?.cancel_reason ?? "사유 없음"}</Text>
            </View>
            <View style={cancelSt.btnRow}>
              <Pressable
                style={[cancelSt.rejectBtn, cancelActionLoading && { opacity: 0.6 }]}
                onPress={() => doCancelModal("reject-cancel")}
                disabled={cancelActionLoading}
              >
                <Text style={cancelSt.rejectTxt}>거절</Text>
              </Pressable>
              <Pressable
                style={[cancelSt.approveBtn, cancelActionLoading && { opacity: 0.6 }]}
                onPress={() => doCancelModal("approve-cancel")}
                disabled={cancelActionLoading}
              >
                <Text style={cancelSt.approveTxt}>{cancelActionLoading ? "처리 중..." : "취소 승인"}</Text>
              </Pressable>
            </View>
            <Pressable style={cancelSt.closeRow} onPress={() => setCancelModalTarget(null)}>
              <Text style={cancelSt.closeTxt}>닫기</Text>
            </Pressable>
          </Pressable>
        </Pressable>
      </Modal>

      {/* 오류 모달 */}
      <Modal visible={errorMsg !== null} transparent animationType="fade">
        <View style={cm.backdrop}>
          <View style={cm.sheet}>
            <Text style={cm.title}>오류</Text>
            <Text style={cm.body}>{errorMsg}</Text>
            <Pressable style={[cm.btn, cm.okBtn, { alignSelf: "stretch" }]} onPress={() => setErrorMsg(null)}>
              <Text style={cm.okTxt}>확인</Text>
            </Pressable>
          </View>
        </View>
      </Modal>
    </View>
  );
}

// "11월 28일 토요일"
function todayLine(): string {
  const d = new Date();
  return `${d.getMonth() + 1}월 ${d.getDate()}일 ${["일", "월", "화", "수", "목", "금", "토"][d.getDay()]}요일`;
}

// 어두운 띠 안의 숫자 한 칸. 오늘 레슨만 밝은 색으로 눈에 띄게 한다
function StatBox({ label, value, highlight, last }: { label: string; value: string; highlight?: boolean; last?: boolean }) {
  return (
    <View style={[s.statBox, !last && s.statBoxLine]}>
      <Text style={s.statLabel}>{label}</Text>
      <Text style={[s.statVal, highlight && s.statValOn]}>{value}</Text>
    </View>
  );
}

function SectionHeader({ title, count }: { title: string; count: number; color?: string; bg?: string }) {
  return (
    <View style={s.sectionHeader}>
      <Text style={s.sectionTitle}>{title}</Text>
      <Text style={s.sectionCount}>{count}</Text>
    </View>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: "#eef2ec" },
  heading: { fontSize: 26, lineHeight: 34, fontFamily: "NotoSansKR_700Bold", color: "#111715", letterSpacing: -0.5, paddingHorizontal: 20, paddingTop: 2, paddingBottom: 16 },
  statsRow: { flexDirection: "row", marginHorizontal: 16, marginBottom: 8, backgroundColor: "#111715", borderRadius: 14, overflow: "hidden" },
  statBox: { flex: 1, paddingVertical: 12, paddingHorizontal: 16 },
  statVal: { fontSize: 18, fontFamily: "NotoSansKR_700Bold", color: "#fff", fontVariant: ["tabular-nums"] },
  statLabel: { fontSize: 12, fontFamily: "NotoSansKR_400Regular", color: "#cdd3cf", marginBottom: 2 },
  sectionHeader: { flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 20, paddingTop: 20, paddingBottom: 8 },
  statBoxLine: { borderRightWidth: 1, borderRightColor: "#2b3531" },
  statValOn: { color: "#c8f25c" },
  dateLine: { fontSize: 13, fontFamily: "NotoSansKR_400Regular", color: "#55605a", paddingHorizontal: 20, paddingTop: 60 },
  sectionCount: { fontSize: 13, fontFamily: "NotoSansKR_500Medium", color: "#111715", fontVariant: ["tabular-nums"] },
  filterHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 20, paddingTop: 20, paddingBottom: 8 },
  filterRow: { flexDirection: "row", gap: 12 },
  filterTab: { paddingBottom: 4, borderBottomWidth: 2, borderBottomColor: "transparent" },
  filterTabOn: { borderBottomColor: "#111715" },
  filterTxt: { fontSize: 13, fontFamily: "NotoSansKR_400Regular", color: "#55605a" },
  filterTxtOn: { fontFamily: "NotoSansKR_700Bold", color: "#111715" },
  linkTxt: { fontSize: 13, fontFamily: "NotoSansKR_500Medium", color: "#111715", textDecorationLine: "underline" },
  listCard: { marginHorizontal: 16, backgroundColor: "#fff", borderRadius: 14, borderWidth: 1, borderColor: "#dde2de", paddingHorizontal: 16 },
  listRow: { flexDirection: "row", alignItems: "center", gap: 8, paddingVertical: 12, minHeight: 68 },
  listRowLine: { borderTopWidth: 1, borderTopColor: "#eef1ee" },
  listName: { fontSize: 16, fontFamily: "NotoSansKR_500Medium", color: "#111715" },
  listMeta: { fontSize: 13, fontFamily: "NotoSansKR_400Regular", color: "#55605a", marginTop: 2, fontVariant: ["tabular-nums"] },
  listEmpty: { fontSize: 13, fontFamily: "NotoSansKR_400Regular", color: "#6b7872", textAlign: "center", paddingVertical: 20 },
  kindBadge: { paddingHorizontal: 8, height: 24, borderRadius: 12, backgroundColor: "#ffefd9", justifyContent: "center" },
  kindBadgeCancel: { backgroundColor: "#fde8e6" },
  kindBadgeTxt: { fontSize: 12, fontFamily: "NotoSansKR_500Medium", color: "#8a4200" },
  kindBadgeTxtCancel: { color: "#a32116" },
  todayRow: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 48 },
  todayTime: { width: 44, fontSize: 14, fontFamily: "NotoSansKR_500Medium", color: "#111715", fontVariant: ["tabular-nums"] },
  todayName: { flex: 1, fontSize: 15, fontFamily: "NotoSansKR_500Medium", color: "#111715" },
  todayTopic: { fontFamily: "NotoSansKR_400Regular", color: "#55605a" },
  todayDone: { color: "#6b7872" },
  todayStatus: { fontSize: 12, fontFamily: "NotoSansKR_400Regular", color: "#55605a" },
  nextBadge: { paddingHorizontal: 10, height: 24, borderRadius: 12, backgroundColor: "#c8f25c", justifyContent: "center" },
  nextBadgeTxt: { fontSize: 12, fontFamily: "NotoSansKR_700Bold", color: "#111715" },
  sectionTitle: { fontSize: 13, fontFamily: "NotoSansKR_400Regular", color: "#55605a" },
  badge: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: 10 },
  badgeTxt: { fontSize: 13, fontFamily: "NotoSansKR_700Bold" },

  // 신청 대기 카드
  pendingCard: { backgroundColor: "#fff", marginHorizontal: 16, marginBottom: 10, borderRadius: 12, padding: 16, borderWidth: 1, borderColor: "#dde2de" },
  pendingRow: { flexDirection: "row", alignItems: "center", gap: 12 },
  pendingLeft: { flex: 1, gap: 4 },
  pendingName: { fontSize: 18, fontFamily: "NotoSansKR_700Bold", color: "#111715" },
  pendingDate: { fontSize: 12, fontFamily: "NotoSansKR_400Regular", color: "#6b7872" },
  pendingMemo: { fontSize: 13, fontFamily: "NotoSansKR_400Regular", color: "#55605a", lineHeight: 18, marginTop: 2 },
  pendingBtns: { flexDirection: "row", gap: 8 },
  squareConfirm: { width: 64, height: 64, borderRadius: 10, alignItems: "center", justifyContent: "center", backgroundColor: "#111715" },
  squareDecline: { width: 64, height: 64, borderWidth: 1, borderColor: "#cdd3cf", borderRadius: 10, alignItems: "center", justifyContent: "center", backgroundColor: "#fff" },
  squareConfirmTxt: { color: "#fff", fontSize: 14, fontFamily: "NotoSansKR_500Medium" },
  squareDeclineTxt: { color: "#55605a", fontSize: 14, fontFamily: "NotoSansKR_500Medium" },

  cancelReqCard: { borderColor: "#8a4200", backgroundColor: "#ffefd9" },
  cancelDetailHint: { color: "#8a4200", fontSize: 12, fontFamily: "NotoSansKR_700Bold", textAlign: "center", lineHeight: 18 },
  cancelReqBanner: { backgroundColor: "#8a4200", borderRadius: 6, alignSelf: "flex-start", paddingHorizontal: 8, paddingVertical: 2, marginBottom: 8 },
  cancelReqBannerTxt: { color: "#fff", fontSize: 11, fontFamily: "NotoSansKR_700Bold" },
  cancelReasonTxt: { fontSize: 12, fontFamily: "NotoSansKR_400Regular", color: "#8a4200", marginTop: 2 },
  moreBtn: { marginHorizontal: 16, marginBottom: 10, padding: 12, backgroundColor: "#f4f6f4", borderRadius: 10, alignItems: "center" },
  moreBtnTxt: { color: "#55605a", fontSize: 13, fontFamily: "NotoSansKR_500Medium" },
  memoBox: { backgroundColor: "#eef2ec", borderRadius: 8, padding: 10, marginTop: 10 },
  memoLabel: { fontSize: 11, color: "#6b7872", marginBottom: 2, fontFamily: "NotoSansKR_500Medium" },
  memoText: { fontSize: 13, fontFamily: "NotoSansKR_400Regular", color: "#55605a", lineHeight: 18 },

  // 오늘 예약
  todayCard: { backgroundColor: "#fff", marginHorizontal: 16, marginBottom: 8, borderRadius: 14, padding: 16, borderWidth: 1, borderColor: "#dde2de" },
  customerName: { fontSize: 15, fontFamily: "NotoSansKR_700Bold", color: "#111715" },
  topicTxt: { fontSize: 12, color: "#55605a", fontFamily: "NotoSansKR_500Medium", marginTop: 1 },
  statusPill: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 10 },
  statusTxt: { fontSize: 12, fontFamily: "NotoSansKR_700Bold" },
  actions: { flexDirection: "row", gap: 8, marginTop: 10 },
  actionBtn: { flex: 1, paddingVertical: 12, borderRadius: 10, alignItems: "center" },
  actionTxt: { color: "#fff", fontSize: 14, fontFamily: "NotoSansKR_500Medium" },
  actionTxtQuiet: { color: "#55605a", fontSize: 14, fontFamily: "NotoSansKR_500Medium" },
  actionTxtDanger: { color: "#a32116", fontSize: 14, fontFamily: "NotoSansKR_500Medium" },
  confirmBtn: { backgroundColor: "#111715" },
  declineBtn: { backgroundColor: "#fff", borderWidth: 1, borderColor: "#cdd3cf" },
  completeBtn: { backgroundColor: "#111715" },
  noshowBtn: { backgroundColor: "#fff", borderWidth: 1, borderColor: "#cdd3cf" },

  emptyBox: { margin: 16, padding: 24, backgroundColor: "#fff", borderRadius: 12, alignItems: "center" },
  emptyText: { color: "#6b7872", fontSize: 14, fontFamily: "NotoSansKR_400Regular" },
});

// 단순 확인 모달 스타일
// 완료할 레슨 (일괄 완료)
const bk = StyleSheet.create({
  box: { backgroundColor: "#fff", marginHorizontal: 16, marginBottom: 10, borderRadius: 12, padding: 12, gap: 6 },
  allRow: { flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 6, paddingHorizontal: 4 },
  allTxt: { fontSize: 13, color: "#55605a", fontFamily: "NotoSansKR_500Medium" },
  row: { flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 10, paddingHorizontal: 4, borderTopWidth: 1, borderTopColor: "#f4f6f4" },
  rowOn: { backgroundColor: "#eef1ee" },
  check: { width: 22, height: 22, borderRadius: 6, borderWidth: 2, borderColor: "#cdd3cf", alignItems: "center", justifyContent: "center" },
  checkOn: { backgroundColor: "#111715", borderColor: "#111715" },
  checkTxt: { color: "#fff", fontSize: 13, fontFamily: "NotoSansKR_700Bold" },
  name: { fontSize: 15, fontFamily: "NotoSansKR_700Bold", color: "#111715" },
  when: { fontSize: 12, fontFamily: "NotoSansKR_400Regular", color: "#55605a", marginTop: 2 },
  noteBtn: { paddingHorizontal: 10, paddingVertical: 8, borderRadius: 8, borderWidth: 1, borderColor: "#111715", backgroundColor: "#fff" },
  noteBtnTxt: { fontSize: 12, color: "#111715", fontFamily: "NotoSansKR_700Bold" },
  submit: { marginTop: 6, backgroundColor: "#111715", paddingVertical: 12, borderRadius: 10, alignItems: "center" },
  submitOff: { backgroundColor: "#cdd3cf" },
  submitTxt: { color: "#fff", fontSize: 14, fontFamily: "NotoSansKR_700Bold" },
  sheet: { backgroundColor: "#fff", borderRadius: 16, padding: 20, width: 320, gap: 12 },
  group: { borderWidth: 1, borderColor: "#dde2de", borderRadius: 10, padding: 12, marginBottom: 8, gap: 4 },
  groupFailed: { borderColor: "#f3c9c5", backgroundColor: "#fde8e6" },
  groupHead: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 2 },
  groupName: { fontSize: 15, fontFamily: "NotoSansKR_700Bold", color: "#111715" },
  groupCount: { fontSize: 12, fontFamily: "NotoSansKR_700Bold", color: "#111715" },
  groupLine: { fontSize: 13, fontFamily: "NotoSansKR_400Regular", color: "#55605a" },
  failReason: { fontSize: 12, fontFamily: "NotoSansKR_400Regular", color: "#a32116", marginBottom: 4 },
  total: { fontSize: 13, fontFamily: "NotoSansKR_700Bold", color: "#111715", textAlign: "center" },
});

const cm = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: "rgba(0,0,0,0.5)", alignItems: "center", justifyContent: "center" },
  sheet: { backgroundColor: "#fff", borderRadius: 16, padding: 24, width: 300, gap: 12 },
  title: { fontSize: 16, fontFamily: "NotoSansKR_700Bold", color: "#111715", textAlign: "center" },
  body: { fontSize: 14, fontFamily: "NotoSansKR_400Regular", color: "#55605a", textAlign: "center" },
  btnRow: { flexDirection: "row", gap: 10 },
  btn: { flex: 1, paddingVertical: 12, borderRadius: 10, alignItems: "center" },
  cancelBtn: { backgroundColor: "#f4f6f4" },
  cancelTxt: { color: "#55605a", fontFamily: "NotoSansKR_500Medium" },
  okBtn: { backgroundColor: "#55605a" },
  okTxt: { color: "#fff", fontFamily: "NotoSansKR_700Bold" },
});

// 피커 모달 스타일
const mm = StyleSheet.create({
  header: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingHorizontal: 20, paddingTop: 20, paddingBottom: 16, backgroundColor: "#fff", borderBottomWidth: 1, borderBottomColor: "#f4f6f4" },
  title: { fontSize: 20, fontFamily: "NotoSansKR_700Bold", color: "#111715" },
  closeBtn: { padding: 4 },
  closeTxt: { fontSize: 18, fontFamily: "NotoSansKR_400Regular", color: "#6b7872" },
});

const cancelSt = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: "rgba(0,0,0,0.55)", alignItems: "center", justifyContent: "center" },
  sheet: { backgroundColor: "#fff", borderRadius: 16, padding: 24, width: 300 },
  title: { fontSize: 16, fontFamily: "NotoSansKR_700Bold", color: "#111715", marginBottom: 16, textAlign: "center" },
  row: { flexDirection: "row", justifyContent: "space-between", paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: "#f4f6f4" },
  label: { fontSize: 13, fontFamily: "NotoSansKR_400Regular", color: "#55605a" },
  value: { fontSize: 13, fontFamily: "NotoSansKR_500Medium", color: "#111715" },
  reasonBox: { backgroundColor: "#ffefd9", borderRadius: 10, padding: 12, marginTop: 16 },
  reasonLabel: { fontSize: 11, color: "#6b7872", fontFamily: "NotoSansKR_500Medium", marginBottom: 4 },
  reasonText: { fontSize: 14, fontFamily: "NotoSansKR_400Regular", color: "#8a4200", lineHeight: 20 },
  btnRow: { flexDirection: "row", gap: 10, marginTop: 16 },
  rejectBtn: { flex: 1, paddingVertical: 12, borderRadius: 10, backgroundColor: "#f4f6f4", alignItems: "center" },
  rejectTxt: { color: "#55605a", fontFamily: "NotoSansKR_700Bold", fontSize: 14 },
  approveBtn: { flex: 1, paddingVertical: 12, borderRadius: 10, backgroundColor: "#a32116", alignItems: "center" },
  approveTxt: { color: "#fff", fontFamily: "NotoSansKR_700Bold", fontSize: 14 },
  closeRow: { marginTop: 12, alignItems: "center" },
  closeTxt: { color: "#6b7872", fontSize: 13, fontFamily: "NotoSansKR_400Regular", paddingVertical: 4 },
});

const pm = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: "rgba(0,0,0,0.5)", alignItems: "center", justifyContent: "center" },
  sheet: { backgroundColor: "#fff", borderRadius: 10, padding: 24, width: 320, gap: 4 },
  title: { fontSize: 15, fontFamily: "NotoSansKR_700Bold", color: "#111715", marginBottom: 10 },
  option: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 12, paddingHorizontal: 8, borderRadius: 10 },
  optionOn: { backgroundColor: "#eef1ee" },
  radio: { width: 18, height: 18, borderRadius: 8, borderWidth: 2, borderColor: "#cdd3cf" },
  radioOn: { borderColor: "#55605a", backgroundColor: "#55605a" },
  optTxt: { fontSize: 15, fontFamily: "NotoSansKR_400Regular", color: "#55605a" },
  optTxtOn: { color: "#55605a", fontFamily: "NotoSansKR_700Bold" },
  customInput: { borderWidth: 1, borderColor: "#dde2de", borderRadius: 10, padding: 10, fontSize: 14, fontFamily: "NotoSansKR_400Regular", marginTop: 4, marginBottom: 4 },
  btnRow: { flexDirection: "row", gap: 10, marginTop: 12 },
  btn: { flex: 1, paddingVertical: 12, borderRadius: 10, alignItems: "center" },
  btnDisabled: { opacity: 0.4 },
  cancelBtn: { backgroundColor: "#f4f6f4" },
  cancelTxt: { color: "#55605a", fontFamily: "NotoSansKR_500Medium", fontSize: 14 },
  confirmTxt: { color: "#fff", fontFamily: "NotoSansKR_700Bold", fontSize: 14 },
});
