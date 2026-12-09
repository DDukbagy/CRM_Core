// 스케줄 탭: 월간 달력, 날짜별 예약·휴무 관리
import { useCallback, useRef, useState } from "react";
import {
  View, Text, ScrollView, Pressable, Modal, TextInput,
  Animated, Dimensions, StyleSheet, ActivityIndicator, PanResponder,
} from "react-native";
import { useFocusEffect } from "expo-router";
import { apiFetch } from "@/lib/api";
import type { BookingRead, CalendarBlockRead, TimeSlotRead, UserRead, UsersListResponse } from "@/types/api";
import {
  STATUS_COLOR, STATUS_LABEL,
  toDateStr, fmtTime, parseTime, timeToY as _timeToY, timeDiff as _timeDiff,
  jsWeekdayToPy, makeBookingGroups,
  toLocalDateStr,
} from "@/lib/bookingUtils";

const { height: SCREEN_H, width: SCREEN_W } = Dimensions.get("window");
const CELL_H = Math.floor((SCREEN_H - 200) / 6);
const PANEL_H = SCREEN_H * 0.52;
// 손잡이를 끌어올렸을 때의 높이
const PANEL_H_MAX = SCREEN_H * 0.88;
const DAYS_KO = ["일", "월", "화", "수", "목", "금", "토"];
const MONTHS = ["1월","2월","3월","4월","5월","6월","7월","8월","9월","10월","11월","12월"];
const START_H = 6, END_H = 22, HOUR_H = 60, TIME_LABEL_W = 52;

// bookingUtils에서 import: STATUS_COLOR, STATUS_LABEL, toDateStr, fmtTime, parseTime, makeBookingGroups

// START_H, HOUR_H를 사용하는 로컬 래퍼
const timeToY = (t: string) => _timeToY(t, START_H, HOUR_H);
const timeDiff = (s: string, e: string) => _timeDiff(s, e, HOUR_H);

// MonthGrid
// 그 날짜에 걸친 블록인지
function coversDate(b: CalendarBlockRead, ds: string) {
  return b.start_date <= ds && ds <= b.end_date;
}

function MonthGrid({
  year, month, bookings, blocks, selectedDate, onSelect, customerMap, recurringOffDays, slots,
}: {
  year: number; month: number;
  bookings: BookingRead[];
  blocks: CalendarBlockRead[];
  selectedDate: string;
  onSelect: (d: string) => void;
  customerMap: Record<string, string>;
  recurringOffDays: number[];
  slots: { id: number; start_time: string; end_time: string }[];
}) {
  const firstDay = new Date(year, month, 1).getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const today = toLocalDateStr();
  const cells: (number | null)[] = [
    ...Array(firstDay).fill(null),
    ...Array.from({ length: daysInMonth }, (_, i) => i + 1),
  ];
  while (cells.length % 7 !== 0) cells.push(null);
  while (cells.length < 42) cells.push(null); // 항상 6행
  const weeks: (number | null)[][] = [];
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));

  return (
    <View style={mg.wrap}>
      <View style={mg.header}>
        {DAYS_KO.map((d, i) => (
          <Text key={d} style={[mg.dayLabel, i === 0 && mg.sun, i === 6 && mg.sat]}>{d}</Text>
        ))}
      </View>
      {weeks.map((week, wi) => (
        <View key={wi} style={mg.week}>
          {week.map((day, di) => {
            if (!day) return <View key={di} style={mg.cell} />;
            const ds = toDateStr(year, month, day);
            const jsDay = new Date(ds + "T00:00:00").getDay();
            const pyDay = jsWeekdayToPy(jsDay);
            const isRecurringOff = recurringOffDays.includes(pyDay);
            const bk = bookings.filter(b => b.when === ds);
            // 임시 휴무일 = 하루 전체 닫기 블록, 정기 휴무일 열기 = OPEN 블록
            const isHoliday = !isRecurringOff && blocks.some(b => b.kind === "CLOSE" && b.time_slot_id === null && coversDate(b, ds));
            const hasWorkOverride = isRecurringOff && blocks.some(b => b.kind === "OPEN" && coversDate(b, ds));
            const regularBk = bk;
            const sessionGroups = makeBookingGroups(regularBk);
            const isToday = ds === today;
            const isSelected = ds === selectedDate;
            return (
              <Pressable key={di} style={[mg.cell, (isHoliday || (isRecurringOff && !hasWorkOverride)) && mg.holidayCell]} onPress={() => onSelect(ds)}>
                <View style={[mg.numWrap, isToday && mg.todayWrap, isSelected && mg.selectedWrap]}>
                  <Text style={[mg.num, di === 0 && mg.sun, di === 6 && mg.sat, (isToday || isSelected) && mg.whiteNum]}>
                    {day}
                  </Text>
                </View>
                {isRecurringOff && !hasWorkOverride ? (
                  <View style={mg.noLessonWrap}>
                    <Text style={mg.noLessonTxt}>레슨없는날</Text>
                  </View>
                ) : isHoliday ? (
                  <View style={mg.holidayChip}>
                    <Text style={mg.holidayTxt}>휴무</Text>
                  </View>
                ) : null}
                {!isHoliday && !(isRecurringOff && !hasWorkOverride) && sessionGroups.slice(0, 2).map((g, gi) => {
                  const b = g.bookings[0];
                  const cname = customerMap[b.guest_id] ?? "예약";
                  const shortName = cname.length > 3 ? cname.slice(0, 3) : cname;
                  const isCancelled = g.bookings.every(bk => bk.status === "CANCELLED");
                  const rep = g.bookings.find(bk => bk.status !== "CANCELLED") ?? b;
                  const detail = isCancelled
                    ? (rep.cancel_reason ? rep.cancel_reason.slice(0, 4) : "거절")
                    : (rep.topic ? rep.topic.slice(0, 4) : null);
                  const label = detail ? `${shortName}·${detail}` : shortName;
                  const color = isCancelled ? "#6b7872" : (STATUS_COLOR[rep.status] ?? "#6b7872");
                  return (
                    <View key={gi} style={[mg.chip, { backgroundColor: color + "20", borderLeftColor: color, borderLeftWidth: 2 }]}>
                      <Text style={[mg.chipTxt, { color }]} numberOfLines={1}>{label}</Text>
                    </View>
                  );
                })}
                {!isHoliday && !(isRecurringOff && !hasWorkOverride) && sessionGroups.length > 2 && <Text style={mg.more}>+{sessionGroups.length - 2}</Text>}
              </Pressable>
            );
          })}
        </View>
      ))}
    </View>
  );
}

const mg = StyleSheet.create({
  wrap: { flex: 1, backgroundColor: "#fff" },
  header: { flexDirection: "row" },
  dayLabel: { flex: 1, textAlign: "center", fontSize: 12, fontFamily: "NotoSansKR_500Medium", color: "#6b7872", paddingVertical: 8 },
  sun: { color: "#a32116" },
  sat: { color: "#55605a" },
  week: { flex: 1, flexDirection: "row" },
  cell: { flex: 1, borderWidth: 0.5, borderColor: "#f4f6f4", padding: 4, overflow: "hidden" },
  numWrap: { width: 22, height: 22, borderRadius: 12, alignItems: "center", justifyContent: "center", marginBottom: 2 },
  todayWrap: { backgroundColor: "#111715" },
  selectedWrap: { backgroundColor: "#111715" },
  num: { fontSize: 12, fontFamily: "NotoSansKR_500Medium", color: "#111715" },
  whiteNum: { color: "#fff", fontFamily: "NotoSansKR_700Bold" },
  chip: { borderRadius: 3, paddingHorizontal: 4, paddingVertical: 1, marginBottom: 2 },
  chipTxt: { fontSize: 11, fontFamily: "NotoSansKR_700Bold" },
  more: { fontSize: 11, fontFamily: "NotoSansKR_400Regular", color: "#6b7872" },
  holidayCell: { backgroundColor: "#ffefd9" },
  holidayChip: { backgroundColor: "#fde8e6", borderRadius: 3, paddingHorizontal: 4, paddingVertical: 1, marginBottom: 2, alignSelf: "flex-start" },
  holidayTxt: { fontSize: 11, fontFamily: "NotoSansKR_700Bold", color: "#a32116" },
  noLessonWrap: { flex: 1, alignItems: "center", justifyContent: "center" },
  noLessonTxt: { fontSize: 11, fontFamily: "NotoSansKR_700Bold", color: "#6b7872", textAlign: "center" },
});

// DayPanel
function DayPanel({
  date, bookings, slots, customerMap, isHoliday, isRecurringOff,
  workOverrideSlotIds, closedSlotBlocks,
  onAction, onBlockDate, onUnblockDate, onOverrideDay, onRestoreRecurring,
  onDeactivateSlots, onReopenSlot, onSaveActivation, onClose, onTimeline, onSelectBooking,
  expanded, onExpand,
}: {
  // 패널을 크게 펼친 상태인지, 바꾸는 함수
  expanded: boolean;
  onExpand: (v: boolean) => void;
  date: string;
  bookings: BookingRead[];
  slots: TimeSlotRead[];
  customerMap: Record<string, string>;
  isHoliday: boolean;
  isRecurringOff: boolean;
  workOverrideSlotIds: Set<number>;
  // 이 날짜에만 닫은 시간: 슬롯 id → 블록 id
  closedSlotBlocks: Map<number, number>;
  onAction: (id: number, action: "confirm" | "complete" | "no-show" | "decline" | "cancel" | "approve-cancel" | "reject-cancel") => void;
  onBlockDate: () => void;
  onUnblockDate: () => void;
  onOverrideDay: () => void;
  onRestoreRecurring: () => void;
  onDeactivateSlots: (ids: number[]) => void;
  onReopenSlot: (blockId: number) => void;
  onSaveActivation: (toAdd: number[], toRemove: number[]) => void;
  onClose: () => void;
  onTimeline: () => void;
  onSelectBooking: (b: BookingRead) => void;
}) {
  const today = toLocalDateStr();
  const jsDay = new Date(date + "T00:00:00").getDay();
  const pyDay = jsWeekdayToPy(jsDay);

  // 중복 시간대 제거 + 시간순 정렬
  const seen = new Set<string>();
  const daySlots = slots
    .filter(s => {
      if (!s.weekdays.includes(pyDay)) return false;
      const key = `${s.start_time}-${s.end_time}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .sort((a, b) => a.start_time.localeCompare(b.start_time));

  const isBlocked = isHoliday || isRecurringOff;
  const hasWorkOverride = workOverrideSlotIds.size > 0;

  // 시간 휴무 선택 (일반 날)
  const [slotSelectMode, setSlotSelectMode] = useState(false);
  const [selectedSlotIds, setSelectedSlotIds] = useState<Set<number>>(new Set());

  function toggleSelect(id: number) {
    setSelectedSlotIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  }
  function exitSelectMode() { setSlotSelectMode(false); setSelectedSlotIds(new Set()); }
  function handleDeactivateComplete() {
    if (selectedSlotIds.size > 0) onDeactivateSlots(Array.from(selectedSlotIds));
    exitSelectMode();
  }

  // 시간 활성화 (휴무/정기휴무 날)
  const [activateMode, setActivateMode] = useState(false);
  const [activateSelected, setActivateSelected] = useState<Set<number>>(new Set());

  function openActivateMode() {
    const initial = new Set(workOverrideSlotIds);
    // 예약/신청이 있는 슬롯은 항상 활성화 상태 유지
    activeBookingSlotIds.forEach(id => initial.add(id));
    setActivateSelected(initial);
    setActivateMode(true);
  }
  function toggleActivate(id: number) {
    setActivateSelected(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  }
  function handleActivateComplete() {
    const toAdd = daySlots.filter(s => activateSelected.has(s.id) && !workOverrideSlotIds.has(s.id)).map(s => s.id);
    // 예약/신청 있는 슬롯은 제거 불가
    const toRemove = daySlots.filter(s => !activateSelected.has(s.id) && workOverrideSlotIds.has(s.id) && !activeBookingSlotIds.has(s.id)).map(s => s.id);
    if (toAdd.length > 0 || toRemove.length > 0) onSaveActivation(toAdd, toRemove);
    setActivateMode(false);
  }

  const activeBookings = bookings.filter(b => b.status !== "CANCELLED");
  const cancelledBookings = bookings.filter(b => b.status === "CANCELLED");
  const activeGroups = makeBookingGroups(activeBookings);
  const cancelledGroups = makeBookingGroups(cancelledBookings);

  const [bookingPage, setBookingPage] = useState(0);
  const bookScrollRef = useRef<ScrollView>(null);
  // 한 쪽의 너비 = 패널 안쪽 너비. 화면 너비로 어림하면 넓은 화면에서 다음 쪽이 비쳐 보여 실제 너비를 잰다
  const [pageW, setPageW] = useState(SCREEN_W - 40);

  // 탭 카테고리 — 지난날짜/오늘이후 구분
  const isPastDate = date < today;
  const pendingBookings = bookings.filter(b => b.status === "REQUESTED" || b.status === "CANCEL_REQUESTED");
  const confirmedBookings = bookings.filter(b => b.status === "CONFIRMED");
  const completedBookings = bookings.filter(b => b.status === "COMPLETED");
  const noShowBookings = bookings.filter(b => b.status === "NO_SHOW");
  const TABS = isPastDate ? [
    { label: "완료됨", data: completedBookings },
    { label: "노쇼", data: noShowBookings },
    { label: "취소됨", data: cancelledBookings },
  ] : [
    { label: "대기중", data: pendingBookings },
    { label: "확정", data: confirmedBookings },
    { label: "취소됨", data: cancelledBookings },
  ];

  // 확정/신청 예약이 있는 슬롯 ID (그날 휴무 처리 전 확인용)
  const activeBookingSlotIds = new Set(
    bookings.filter(b => b.status === "REQUESTED" || b.status === "CONFIRMED").flatMap(b => b.time_slot_ids)
  );
  const hasActiveBookingsOnDay = activeBookingSlotIds.size > 0;
  // 시간 → 그 시간에 걸린 예약 (취소된 것은 뺀다). 타임슬롯 줄에 표시한다
  const slotBooking = new Map<number, BookingRead>();
  for (const b of activeBookings) for (const id of b.time_slot_ids) slotBooking.set(id, b);

  // 예약 카드 한 장. compact = 좌우로 나눈 칸에 들어갈 때 (여백을 줄인다)
  const renderCard = (group: ReturnType<typeof makeBookingGroups>[number], key: string, isCancelled: boolean, compact: boolean) => {
    const b = group.bookings[0];
    const color = isCancelled ? "#6b7872" : (STATUS_COLOR[b.status] ?? "#6b7872");
    return (
        <View key={key} style={[dp.bookCard, compact && dp.bookCardCompact, { borderLeftColor: color, opacity: isCancelled ? 0.65 : 1 }]}>
          <View style={dp.bookTop}>
            <View style={[dp.badge, { backgroundColor: color + "20" }]}>
              <Text style={[dp.badgeTxt, { color }]}>{STATUS_LABEL[b.status] ?? b.status}</Text>
            </View>
            <Text style={[dp.customerName, isCancelled && { color: "#6b7872" }]}>{customerMap[b.guest_id] ?? b.guest_id.slice(0, 8)}</Text>
          </View>
          {group.startTime && group.endTime && (
            <Text style={[dp.bookTime, isCancelled && { color: "#6b7872" }]}>{fmtTime(group.startTime)} ~ {fmtTime(group.endTime)}</Text>
          )}
          {b.topic ? <Text style={[dp.topic, isCancelled && { color: "#6b7872" }]}>{b.topic}</Text> : null}
          {isCancelled && b.cancel_reason && (
            <Text style={{ fontSize: 11, fontFamily: "NotoSansKR_400Regular", color: "#6b7872", marginTop: 2 }}>사유: {b.cancel_reason}</Text>
          )}
          {b.status === "REQUESTED" && (
            <View style={[dp.actions, compact && { gap: 6 }]}>
              {date > today && (
                <Pressable style={[dp.actionBtn, compact && dp.actionBtnCompact, { backgroundColor: "#55605a" }]} onPress={() => onAction(b.id, "confirm")}>
                  <Text style={dp.actionTxt}>확정</Text>
                </Pressable>
              )}
              <Pressable style={[dp.actionBtn, compact && dp.actionBtnCompact, { backgroundColor: "#6b7872" }]} onPress={() => onAction(b.id, "decline")}>
                <Text style={dp.actionTxt}>거절</Text>
              </Pressable>
            </View>
          )}
          {b.status === "CANCEL_REQUESTED" && (
            <View>
              <Text style={dp.cancelReqTxt}>고객이 취소를 신청했습니다</Text>
              <View style={[dp.actions, compact && { gap: 6 }]}>
                <Pressable style={[dp.actionBtn, compact && dp.actionBtnCompact, { backgroundColor: "#a32116" }]} onPress={() => onAction(b.id, "approve-cancel")}>
                  <Text style={dp.actionTxt}>취소 승인</Text>
                </Pressable>
                <Pressable style={[dp.actionBtn, compact && dp.actionBtnCompact, { backgroundColor: "#55605a" }]} onPress={() => onAction(b.id, "reject-cancel")}>
                  <Text style={dp.actionTxt}>취소 거절</Text>
                </Pressable>
              </View>
            </View>
          )}
          {b.status === "CONFIRMED" && date <= today && (
            <View style={[dp.actions, compact && { gap: 6 }]}>
              <Pressable style={[dp.actionBtn, compact && dp.actionBtnCompact, { backgroundColor: "#111715" }]} onPress={() => onAction(b.id, "complete")}>
                <Text style={dp.actionTxt}>완료</Text>
              </Pressable>
              <Pressable style={[dp.actionBtn, compact && dp.actionBtnCompact, { backgroundColor: "#a32116" }]} onPress={() => onAction(b.id, "no-show")}>
                <Text style={dp.actionTxt}>노쇼</Text>
              </Pressable>
            </View>
          )}
          {!isCancelled && (
            <Pressable style={dp.detailBtn} onPress={() => onSelectBooking(b)}>
              <Text style={dp.detailBtnTxt}>상세 보기</Text>
            </Pressable>
          )}
        </View>
    );
  };

  const handlePan = PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onPanResponderRelease: (_, gs) => {
      if (Math.abs(gs.dy) < 8) onExpand(!expanded);
      else if (gs.dy < -30) onExpand(true);
      else if (gs.dy > 30) { if (expanded) onExpand(false); else onClose(); }
    },
  });

  return (
    <View style={dp.wrap}>
      <View style={dp.handleArea} {...handlePan.panHandlers} accessibilityRole="button" accessibilityLabel={expanded ? "패널 줄이기" : "패널 크게 보기"}>
        <View style={dp.handle} />
      </View>
      <View style={dp.header}>
        <Text style={dp.dateTitle}>{date} ({DAYS_KO[jsDay]})</Text>
        <View style={dp.headerRight}>
          {!isHoliday && (!isRecurringOff || hasWorkOverride) && (
            <Pressable style={dp.timelineBtn} onPress={onTimeline}>
              <Text style={dp.timelineTxt}>타임라인 →</Text>
            </Pressable>
          )}
          <Pressable onPress={onClose} style={{ marginLeft: 12 }}>
            <Text style={dp.closeTxt}>✕</Text>
          </Pressable>
        </View>
      </View>

      <ScrollView showsVerticalScrollIndicator={false}>
        {/* 예약: 1쪽 = 앞의 두 상태를 좌우로, 2쪽(옆으로 밀기) = 취소됨 */}
        <View style={dp.bookingHeader}>
          <Text style={dp.sectionTitle}>예약</Text>
          <View style={dp.tabRow}>
            {[`${TABS[0].label} · ${TABS[1].label}`, `${TABS[2].label}${TABS[2].data.length > 0 ? ` ${TABS[2].data.length}` : ""}`].map((label, i) => (
              <Pressable
                key={i}
                style={[dp.tabPill, bookingPage === i && dp.tabPillActive]}
                onPress={() => {
                  bookScrollRef.current?.scrollTo({ x: i * pageW, animated: true });
                  setBookingPage(i);
                }}
              >
                <Text style={[dp.tabPillTxt, bookingPage === i && dp.tabPillTxtActive]}>{label}</Text>
              </Pressable>
            ))}
          </View>
        </View>

        <View onLayout={(e) => setPageW(e.nativeEvent.layout.width)}>
          <ScrollView
            ref={bookScrollRef}
            horizontal
            pagingEnabled
            showsHorizontalScrollIndicator={false}
            onMomentumScrollEnd={(e) => {
              setBookingPage(Math.round(e.nativeEvent.contentOffset.x / pageW));
            }}
          >
            <View style={{ width: pageW, minHeight: 80, flexDirection: "row", gap: 8 }}>
              {TABS.slice(0, 2).map((tab, ti) => {
                const groups = makeBookingGroups(tab.data);
                return (
                  <View key={ti} style={[dp.bookCol, ti === 1 && dp.bookColRight]}>
                    <Text style={dp.bookColTitle}>{tab.label}{groups.length > 0 ? ` ${groups.length}` : ""}</Text>
                    {groups.length === 0
                      ? <Text style={dp.empty}>없음</Text>
                      : groups.map((group, gi) => renderCard(group, `${ti}-${gi}`, false, true))}
                  </View>
                );
              })}
            </View>
            <View style={{ width: pageW, minHeight: 80 }}>
              {cancelledGroups.length === 0
                ? <Text style={dp.empty}>취소된 예약 없음</Text>
                : cancelledGroups.map((group, gi) => renderCard(group, `c-${gi}`, true, false))}
            </View>
          </ScrollView>
        </View>

        {/* 타임슬롯 */}
        <View style={dp.slotHeader}>
          <Text style={dp.sectionTitle}>타임슬롯</Text>
          <View style={{ flexDirection: "row", gap: 8, flexWrap: "wrap" }}>
            {/* 일반 날 (그 요일에 슬롯이 없으면 이미 휴무라 숨김) */}
            {!isBlocked && !isPastDate && daySlots.length > 0 && (
              <>
                <Pressable style={dp.blockBtn} onPress={onBlockDate}>
                  <Text style={dp.blockTxt}>휴일전환</Text>
                </Pressable>
                <Pressable style={dp.timeSelectBtn} onPress={() => setSlotSelectMode(true)}>
                  <Text style={dp.timeSelectTxt}>시간 휴무 선택</Text>
                </Pressable>
              </>
            )}
            {/* 휴무 날 */}
            {isHoliday && !isPastDate && (
              <Pressable style={dp.unblockBtn} onPress={onUnblockDate}>
                <Text style={dp.unblockTxt}>영업일전환</Text>
              </Pressable>
            )}
            {/* 정기 휴무 날 */}
            {isRecurringOff && !hasWorkOverride && !isPastDate && (
              <Pressable style={dp.overrideBtn} onPress={onOverrideDay}>
                <Text style={dp.overrideTxt}>이번만 전체영업</Text>
              </Pressable>
            )}
            {isRecurringOff && hasWorkOverride && !hasActiveBookingsOnDay && !isPastDate && (
              <Pressable style={dp.unblockBtn} onPress={onRestoreRecurring}>
                <Text style={dp.unblockTxt}>영업일전환 취소</Text>
              </Pressable>
            )}
            {/* 시간 활성화 — 휴무/정기휴무 공통 */}
            {isBlocked && !isPastDate && (
              <Pressable style={dp.activateBtn} onPress={openActivateMode}>
                <Text style={dp.activateTxt}>시간 활성화</Text>
              </Pressable>
            )}
          </View>
        </View>

        {isHoliday && (
          <View style={dp.holidayBanner}>
            <Text style={dp.holidayBannerTxt}>휴무일 {hasWorkOverride ? `— ${workOverrideSlotIds.size}개 시간 활성화됨` : "— 시간 활성화로 특정 시간만 열 수 있습니다"}</Text>
          </View>
        )}
        {isRecurringOff && (
          <View style={[dp.holidayBanner, { backgroundColor: hasWorkOverride ? "#eef1ee" : "#f4f6f4" }]}>
            <Text style={[dp.holidayBannerTxt, { color: hasWorkOverride ? "#111715" : "#55605a" }]}>
              {hasWorkOverride ? `${workOverrideSlotIds.size}개 시간 활성화됨` : "정기 휴무 요일 — 시간 활성화로 특정 시간만 열 수 있습니다"}
            </Text>
          </View>
        )}

        {daySlots.length === 0 ? (
          <Text style={dp.empty}>이 요일 슬롯 없음</Text>
        ) : daySlots.map(slot => {
          const activated = workOverrideSlotIds.has(slot.id);
          const booked = slotBooking.get(slot.id);
          const bookedColor = booked ? (STATUS_COLOR[booked.status] ?? "#6b7872") : undefined;
          return (
            <View key={slot.id} style={[dp.slotRow, isBlocked && !activated && dp.slotRowBlocked, isBlocked && activated && dp.slotRowActivated, booked && { borderLeftWidth: 3, borderLeftColor: bookedColor }]}>
              <Text style={[dp.slotTime, isBlocked && !activated && dp.slotTimeInactive]}>
                {fmtTime(slot.start_time)} ~ {fmtTime(slot.end_time)}
              </Text>
              {booked && (
                <Pressable style={[dp.slotBooked, { backgroundColor: bookedColor + "20" }]} onPress={() => onSelectBooking(booked)}>
                  <Text style={[dp.slotBookedTxt, { color: bookedColor }]} numberOfLines={1}>
                    {STATUS_LABEL[booked.status] ?? booked.status} · {customerMap[booked.guest_id] ?? booked.guest_id.slice(0, 8)}
                  </Text>
                </Pressable>
              )}
              {isBlocked && activated && (
                <View style={dp.activatedBadge}>
                  <Text style={dp.activatedTxt}>활성화됨</Text>
                </View>
              )}
              {isBlocked && !activated && (
                <View style={dp.inactiveBadge}>
                  <Text style={dp.inactiveTxt}>차단됨</Text>
                </View>
              )}
              {!isBlocked && !slot.is_active && (
                <View style={dp.inactiveBadge}>
                  <Text style={dp.inactiveTxt}>비활성</Text>
                </View>
              )}
              {!isBlocked && slot.is_active && closedSlotBlocks.has(slot.id) && (
                <Pressable style={dp.inactiveBadge} onPress={() => onReopenSlot(closedSlotBlocks.get(slot.id)!)}>
                  <Text style={dp.inactiveTxt}>시간 휴무 · 해제</Text>
                </Pressable>
              )}
            </View>
          );
        })}
        <View style={{ height: 24 }} />
      </ScrollView>

      {/* 시간 휴무 선택 모달 (일반 날) */}
      <Modal visible={slotSelectMode} transparent animationType="fade">
        <View style={dp.selectOverlay}>
          <View style={dp.selectSheet}>
            <View style={dp.selectHeader}>
              <Text style={dp.selectTitle}>시간 휴무 선택</Text>
              <View style={{ flexDirection: "row", gap: 8 }}>
                <Pressable style={dp.cancelSelectBtn} onPress={exitSelectMode}>
                  <Text style={dp.cancelSelectTxt}>취소</Text>
                </Pressable>
                <Pressable style={dp.completeBtn} onPress={handleDeactivateComplete}>
                  <Text style={dp.completeBtnTxt}>완료{selectedSlotIds.size > 0 ? ` (${selectedSlotIds.size})` : ""}</Text>
                </Pressable>
              </View>
            </View>
            {daySlots.map(slot => (
              <Pressable
                key={slot.id}
                style={[dp.slotRow, selectedSlotIds.has(slot.id) && dp.slotRowSelected, (!slot.is_active || closedSlotBlocks.has(slot.id)) && dp.slotRowInactive]}
                onPress={() => slot.is_active && !closedSlotBlocks.has(slot.id) && toggleSelect(slot.id)}
              >
                <View style={[dp.checkbox, selectedSlotIds.has(slot.id) && dp.checkboxOn]}>
                  {selectedSlotIds.has(slot.id) && <Text style={dp.checkmark}>✓</Text>}
                </View>
                <Text style={[dp.slotTime, !slot.is_active && dp.slotTimeInactive]}>
                  {fmtTime(slot.start_time)} ~ {fmtTime(slot.end_time)}
                </Text>
                {!slot.is_active && <View style={dp.inactiveBadge}><Text style={dp.inactiveTxt}>이미 비활성</Text></View>}
                {slot.is_active && closedSlotBlocks.has(slot.id) && <View style={dp.inactiveBadge}><Text style={dp.inactiveTxt}>이미 휴무</Text></View>}
              </Pressable>
            ))}
          </View>
        </View>
      </Modal>

      {/* 시간 활성화 모달 (휴무/정기휴무 날) */}
      <Modal visible={activateMode} transparent animationType="fade">
        <View style={dp.selectOverlay}>
          <View style={dp.selectSheet}>
            <View style={dp.selectHeader}>
              <Text style={dp.selectTitle}>시간 활성화</Text>
              <Text style={{ fontSize: 11, fontFamily: "NotoSansKR_400Regular", color: "#6b7872", marginTop: 2 }}>레슨을 열 시간을 선택하세요</Text>
              <View style={{ flexDirection: "row", gap: 8 }}>
                <Pressable style={dp.cancelSelectBtn} onPress={() => setActivateMode(false)}>
                  <Text style={dp.cancelSelectTxt}>취소</Text>
                </Pressable>
                <Pressable style={dp.completeBtn} onPress={handleActivateComplete}>
                  <Text style={dp.completeBtnTxt}>저장 ({activateSelected.size})</Text>
                </Pressable>
              </View>
            </View>
            {daySlots.map(slot => {
              const isOn = activateSelected.has(slot.id);
              const hasBooking = activeBookingSlotIds.has(slot.id);
              return (
                <Pressable
                  key={slot.id}
                  style={[dp.slotRow, isOn && dp.slotRowActivated]}
                  onPress={() => !hasBooking && toggleActivate(slot.id)}
                >
                  <View style={[dp.checkbox, isOn && dp.checkboxGreen]}>
                    {isOn && <Text style={dp.checkmark}>✓</Text>}
                  </View>
                  <Text style={[dp.slotTime, !isOn && { color: "#6b7872" }]}>
                    {fmtTime(slot.start_time)} ~ {fmtTime(slot.end_time)}
                  </Text>
                  {hasBooking
                    ? <View style={[dp.activatedBadge, { backgroundColor: "#eef1ee" }]}><Text style={[dp.activatedTxt, { color: "#55605a" }]}>예약있음</Text></View>
                    : isOn && <View style={dp.activatedBadge}><Text style={dp.activatedTxt}>활성화</Text></View>
                  }
                </Pressable>
              );
            })}
          </View>
        </View>
      </Modal>
    </View>
  );
}

const dp = StyleSheet.create({
  wrap: { flex: 1, backgroundColor: "#fff", borderTopLeftRadius: 20, borderTopRightRadius: 20, paddingHorizontal: 20, paddingTop: 12, borderTopWidth: 1, borderTopColor: "#dde2de" },
  handleArea: { paddingTop: 12, paddingBottom: 16, marginTop: -12, cursor: "grab" as never },
  handle: { width: 36, height: 4, backgroundColor: "#cdd3cf", borderRadius: 2, alignSelf: "center" },
  header: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 12 },
  headerRight: { flexDirection: "row", alignItems: "center" },
  dateTitle: { fontSize: 16, fontFamily: "NotoSansKR_700Bold", color: "#111715" },
  timelineBtn: { backgroundColor: "#eef1ee", paddingHorizontal: 10, paddingVertical: 4, borderRadius: 10 },
  timelineTxt: { fontSize: 12, color: "#111715", fontFamily: "NotoSansKR_500Medium" },
  closeTxt: { fontSize: 16, fontFamily: "NotoSansKR_400Regular", color: "#6b7872" },
  sectionTitle: { fontSize: 13, fontFamily: "NotoSansKR_500Medium", color: "#55605a", marginBottom: 8, marginTop: 4 },
  empty: { textAlign: "center", color: "#6b7872", fontSize: 13, fontFamily: "NotoSansKR_400Regular", marginVertical: 12 },
  bookCard: { borderLeftWidth: 3, backgroundColor: "#eef2ec", borderRadius: 10, padding: 16, marginBottom: 10 },
  bookCardCompact: { padding: 12 },
  bookCol: { flex: 1, minWidth: 0 },
  // 두 칸 사이의 세로 구분선
  bookColRight: { borderLeftWidth: 1, borderLeftColor: "#dde2de", paddingLeft: 8 },
  bookColTitle: { fontSize: 12, fontFamily: "NotoSansKR_700Bold", color: "#55605a", marginBottom: 8 },
  actionBtnCompact: { paddingVertical: 8, paddingHorizontal: 4 },
  slotBooked: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: 10, maxWidth: "60%", marginRight: 6 },
  slotBookedTxt: { fontSize: 11, fontFamily: "NotoSansKR_500Medium" },
  bookTop: { flexDirection: "row", alignItems: "center", gap: 8, marginBottom: 4 },
  badge: { paddingHorizontal: 8, paddingVertical: 4, borderRadius: 10 },
  badgeTxt: { fontSize: 11, fontFamily: "NotoSansKR_500Medium" },
  customerName: { fontSize: 15, fontFamily: "NotoSansKR_500Medium", color: "#111715" },
  topic: { fontSize: 13, fontFamily: "NotoSansKR_400Regular", color: "#55605a", marginBottom: 6 },
  actions: { flexDirection: "row", gap: 8 },
  actionBtn: { flex: 1, padding: 10, borderRadius: 8, alignItems: "center" },
  actionTxt: { color: "#fff", fontSize: 13, fontFamily: "NotoSansKR_500Medium" },
  bookTime: { fontSize: 13, fontFamily: "NotoSansKR_400Regular", color: "#55605a", marginBottom: 4 },
  cancelReqTxt: { fontSize: 12, color: "#8a4200", fontFamily: "NotoSansKR_500Medium", marginBottom: 6, marginTop: 2 },
  detailBtn: { marginTop: 8, padding: 8, borderRadius: 8, borderWidth: 1, borderColor: "#dde2de", alignItems: "center" },
  detailBtnTxt: { fontSize: 12, color: "#55605a", fontFamily: "NotoSansKR_500Medium" },
  bookingHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 10, marginTop: 4 },
  tabRow: { flexDirection: "row", gap: 6 },
  tabPill: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 10, borderWidth: 1, borderColor: "#dde2de", backgroundColor: "#eef2ec" },
  tabPillActive: { borderColor: "#55605a", backgroundColor: "#eef1ee" },
  tabPillTxt: { fontSize: 12, color: "#55605a", fontFamily: "NotoSansKR_500Medium" },
  tabPillTxtActive: { color: "#55605a", fontFamily: "NotoSansKR_700Bold" },
  selectOverlay: { flex: 1, backgroundColor: "rgba(0,0,0,0.6)", justifyContent: "flex-end" },
  selectSheet: { backgroundColor: "#fff", borderTopLeftRadius: 20, borderTopRightRadius: 20, padding: 20, paddingBottom: 40 },
  selectHeader: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 16 },
  selectTitle: { fontSize: 16, fontFamily: "NotoSansKR_700Bold", color: "#111715" },
  slotHeader: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginTop: 12, marginBottom: 8 },
  blockBtn: { backgroundColor: "#ffefd9", paddingHorizontal: 10, paddingVertical: 4, borderRadius: 8 },
  blockTxt: { fontSize: 12, color: "#8a4200", fontFamily: "NotoSansKR_500Medium" },
  timeSelectBtn: { backgroundColor: "#eef1ee", paddingHorizontal: 10, paddingVertical: 4, borderRadius: 8 },
  timeSelectTxt: { fontSize: 12, color: "#55605a", fontFamily: "NotoSansKR_500Medium" },
  cancelSelectBtn: { backgroundColor: "#dde2de", paddingHorizontal: 10, paddingVertical: 4, borderRadius: 8 },
  cancelSelectTxt: { fontSize: 12, color: "#55605a", fontFamily: "NotoSansKR_500Medium" },
  completeBtn: { backgroundColor: "#111715", paddingHorizontal: 12, paddingVertical: 4, borderRadius: 8 },
  completeBtnTxt: { fontSize: 12, color: "#fff", fontFamily: "NotoSansKR_700Bold" },
  slotRow: { flexDirection: "row", alignItems: "center", backgroundColor: "#eef2ec", borderRadius: 8, padding: 12, marginBottom: 8 },
  slotRowSelected: { backgroundColor: "#eef1ee", borderWidth: 1.5, borderColor: "#55605a" },
  slotRowInactive: { backgroundColor: "#f4f6f4", opacity: 0.7 },
  slotTime: { fontSize: 14, fontFamily: "NotoSansKR_500Medium", color: "#111715", flex: 1 },
  slotTimeInactive: { color: "#6b7872" },
  checkbox: { width: 24, height: 24, borderRadius: 12, borderWidth: 2, borderColor: "#cdd3cf", backgroundColor: "#fff", alignItems: "center", justifyContent: "center", marginRight: 12 },
  checkboxOn: { borderColor: "#55605a", backgroundColor: "#55605a" },
  checkmark: { color: "#fff", fontSize: 14, fontFamily: "NotoSansKR_700Bold", lineHeight: 17 },
  unblockBtn: { backgroundColor: "#eef1ee", paddingHorizontal: 10, paddingVertical: 4, borderRadius: 8 },
  unblockTxt: { fontSize: 12, color: "#111715", fontFamily: "NotoSansKR_500Medium" },
  overrideBtn: { backgroundColor: "#eef1ee", paddingHorizontal: 10, paddingVertical: 4, borderRadius: 8 },
  overrideTxt: { fontSize: 12, color: "#55605a", fontFamily: "NotoSansKR_500Medium" },
  activateBtn: { backgroundColor: "#eef1ee", paddingHorizontal: 10, paddingVertical: 4, borderRadius: 8, borderWidth: 1, borderColor: "#cdd3cf" },
  activateTxt: { fontSize: 12, color: "#111715", fontFamily: "NotoSansKR_500Medium" },
  slotRowBlocked: { backgroundColor: "#eef2ec", opacity: 0.6 },
  slotRowActivated: { backgroundColor: "#eef1ee", borderWidth: 1.5, borderColor: "#cdd3cf" },
  activatedBadge: { backgroundColor: "#eef1ee", paddingHorizontal: 8, paddingVertical: 2, borderRadius: 10 },
  activatedTxt: { fontSize: 11, color: "#111715", fontFamily: "NotoSansKR_500Medium" },
  checkboxGreen: { borderColor: "#111715", backgroundColor: "#111715" },
  holidayBanner: { backgroundColor: "#fde8e6", borderRadius: 8, padding: 10, marginBottom: 8 },
  holidayBannerTxt: { fontSize: 13, color: "#a32116", fontFamily: "NotoSansKR_500Medium", textAlign: "center" },
  inactiveBadge: { backgroundColor: "#dde2de", borderRadius: 4, paddingHorizontal: 6, paddingVertical: 2 },
  inactiveTxt: { fontSize: 11, color: "#55605a", fontFamily: "NotoSansKR_500Medium" },
});

// TimelineView
function TimelineView({
  date, bookings, slots, customerMap, onAction, onBack,
}: {
  date: string;
  bookings: BookingRead[];
  slots: TimeSlotRead[];
  customerMap: Record<string, string>;
  onAction: (id: number, action: "confirm" | "complete" | "no-show" | "decline" | "cancel") => void;
  onBack: () => void;
}) {
  const today = toLocalDateStr();
  const dow = new Date(date + "T00:00:00").getDay();
  const daySlots = slots.filter(s => s.weekdays.includes(dow));
  const dayBookings = bookings.filter(b => b.when === date && b.status !== "CANCELLED");
  const timelineH = (END_H - START_H) * HOUR_H;

  type TlEvent = { id: string; top: number; height: number; label: string; color: string; bg: string };
  const events: TlEvent[] = [];

  dayBookings.forEach(b => {
    const slot = b.start_time && b.end_time ? { start_time: b.start_time, end_time: b.end_time } : null;
    if (slot) {
      events.push({
        id: `b-${b.id}`,
        top: timeToY(slot.start_time),
        height: Math.max(timeDiff(slot.start_time, slot.end_time), HOUR_H * 0.5),
        label: `${fmtTime(slot.start_time)}~${fmtTime(slot.end_time)}  ${customerMap[b.guest_id] ?? ""} · ${b.topic ?? ""}`,
        color: STATUS_COLOR[b.status] ?? "#6b7872",
        bg: (STATUS_COLOR[b.status] ?? "#6b7872") + "18",
      });
    }
  });

  daySlots.forEach(slot => {
    const hasBk = dayBookings.some(b => b.time_slot_ids.includes(slot.id));
    if (!hasBk) {
      events.push({
        id: `s-${slot.id}`,
        top: timeToY(slot.start_time),
        height: Math.max(timeDiff(slot.start_time, slot.end_time), HOUR_H * 0.5),
        label: `${fmtTime(slot.start_time)}~${fmtTime(slot.end_time)}  ${slot.is_active ? "가용" : "비활성"}`,
        color: slot.is_active ? "#111715" : "#6b7872",
        bg: slot.is_active ? "#eef1ee" : "#eef2ec",
      });
    }
  });

  return (
    <View style={{ flex: 1, backgroundColor: "#fff" }}>
      <View style={tl.header}>
        <Pressable onPress={onBack} style={tl.backBtn}>
          <Text style={tl.backTxt}>‹ 달력</Text>
        </Pressable>
        <Text style={tl.headerTitle}>{date}</Text>
        <View style={{ width: 60 }} />
      </View>

      <ScrollView>
        {/* 예약 카드 목록 */}
        {dayBookings.length > 0 && (
          <View style={{ paddingHorizontal: 16, paddingTop: 12 }}>
            <Text style={tl.sectionTitle}>예약 목록</Text>
            {dayBookings.map(b => {
              const slot = b.start_time && b.end_time ? { start_time: b.start_time, end_time: b.end_time } : null;
              return (
                <View key={b.id} style={[tl.bkCard, { borderLeftColor: STATUS_COLOR[b.status] ?? "#6b7872" }]}>
                  <View style={tl.bkTop}>
                    <Text style={tl.bkName}>{customerMap[b.guest_id] ?? b.guest_id.slice(0, 8)}</Text>
                    <View style={[tl.badge, { backgroundColor: (STATUS_COLOR[b.status] ?? "#6b7872") + "20" }]}>
                      <Text style={[tl.badgeTxt, { color: STATUS_COLOR[b.status] ?? "#6b7872" }]}>
                        {STATUS_LABEL[b.status] ?? b.status}
                      </Text>
                    </View>
                  </View>
                  {slot && <Text style={tl.bkTime}>{fmtTime(slot.start_time)} ~ {fmtTime(slot.end_time)}</Text>}
                  {b.topic ? <Text style={tl.bkTopic}>{b.topic}</Text> : null}
                  {b.status === "REQUESTED" && (
                    <View style={tl.actions}>
                      {date > today && (
                        <Pressable style={[tl.btn, { backgroundColor: "#55605a" }]} onPress={() => onAction(b.id, "confirm")}>
                          <Text style={tl.btnTxt}>확정</Text>
                        </Pressable>
                      )}
                      <Pressable style={[tl.btn, { backgroundColor: "#6b7872" }]} onPress={() => onAction(b.id, "decline")}>
                        <Text style={tl.btnTxt}>거절</Text>
                      </Pressable>
                    </View>
                  )}
                  {b.status === "CONFIRMED" && date <= today && (
                    <View style={tl.actions}>
                      <Pressable style={[tl.btn, { backgroundColor: "#111715" }]} onPress={() => onAction(b.id, "complete")}>
                        <Text style={tl.btnTxt}>완료</Text>
                      </Pressable>
                      <Pressable style={[tl.btn, { backgroundColor: "#a32116" }]} onPress={() => onAction(b.id, "no-show")}>
                        <Text style={tl.btnTxt}>노쇼</Text>
                      </Pressable>
                    </View>
                  )}
                </View>
              );
            })}
          </View>
        )}

        {/* 타임라인 */}
        <Text style={[tl.sectionTitle, { paddingHorizontal: 16, paddingTop: 16 }]}>타임라인</Text>
        <View style={{ flexDirection: "row", paddingBottom: 20 }}>
          <View style={{ width: TIME_LABEL_W }}>
            {Array.from({ length: END_H - START_H }, (_, i) => (
              <View key={i} style={{ height: HOUR_H, justifyContent: "flex-start", paddingTop: 4, alignItems: "flex-end", paddingRight: 8 }}>
                <Text style={tl.timeLabel}>{String(START_H + i).padStart(2, "0")}:00</Text>
              </View>
            ))}
          </View>
          <View style={{ flex: 1, height: timelineH, position: "relative" }}>
            {Array.from({ length: END_H - START_H }, (_, i) => (
              <View key={i} style={[tl.hourLine, { top: i * HOUR_H }]} />
            ))}
            {events.map(ev => (
              <View key={ev.id} style={[tl.event, { top: ev.top, height: ev.height, backgroundColor: ev.bg, borderLeftColor: ev.color }]}>
                <Text style={[tl.eventLabel, { color: ev.color }]} numberOfLines={2}>{ev.label}</Text>
              </View>
            ))}
          </View>
        </View>
      </ScrollView>
    </View>
  );
}

const tl = StyleSheet.create({
  header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 16, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: "#f4f6f4" },
  backBtn: { width: 60 },
  backTxt: { fontSize: 15, color: "#111715", fontFamily: "NotoSansKR_500Medium" },
  headerTitle: { fontSize: 16, fontFamily: "NotoSansKR_700Bold", color: "#111715" },
  sectionTitle: { fontSize: 13, fontFamily: "NotoSansKR_500Medium", color: "#55605a", marginBottom: 8 },
  bkCard: { borderLeftWidth: 3, backgroundColor: "#eef2ec", borderRadius: 8, padding: 12, marginBottom: 8 },
  bkTop: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 4 },
  bkName: { fontSize: 15, fontFamily: "NotoSansKR_700Bold", color: "#111715" },
  badge: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: 10 },
  badgeTxt: { fontSize: 11, fontFamily: "NotoSansKR_500Medium" },
  bkTime: { fontSize: 12, fontFamily: "NotoSansKR_400Regular", color: "#55605a", marginBottom: 2 },
  bkTopic: { fontSize: 13, fontFamily: "NotoSansKR_400Regular", color: "#55605a" },
  actions: { flexDirection: "row", gap: 8, marginTop: 8 },
  btn: { flex: 1, padding: 8, borderRadius: 8, alignItems: "center" },
  btnTxt: { color: "#fff", fontSize: 13, fontFamily: "NotoSansKR_500Medium" },
  timeLabel: { fontSize: 11, fontFamily: "NotoSansKR_400Regular", color: "#6b7872" },
  hourLine: { position: "absolute", left: 0, right: 0, height: 1, backgroundColor: "#f4f6f4" },
  event: { position: "absolute", left: 4, right: 4, borderLeftWidth: 3, borderRadius: 6, padding: 6, overflow: "hidden" },
  eventLabel: { fontSize: 12, fontFamily: "NotoSansKR_500Medium" },
});

// Main
type ConfirmState = { title: string; body: string; isDecline?: boolean; onConfirm: (reason?: string) => Promise<void> } | null;

export default function ScheduleScreen() {
  const now = new Date();
  const [year, setYear] = useState(now.getFullYear());
  const [month, setMonth] = useState(now.getMonth());
  const [selectedDate, setSelectedDate] = useState("");
  const [panelVisible, setPanelVisible] = useState(false);
  const [viewMode, setViewMode] = useState<"month" | "timeline">("month");
  const panelAnim = useRef(new Animated.Value(0)).current;
  const [panelExpanded, setPanelExpanded] = useState(false);
  const [loading, setLoading] = useState(true);
  const [confirm, setConfirm] = useState<ConfirmState>(null);
  const [confirmLoading, setConfirmLoading] = useState(false);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);
  const [declineReason, setDeclineReason] = useState("");

  const [bookings, setBookings] = useState<BookingRead[]>([]);
  const [slots, setSlots] = useState<TimeSlotRead[]>([]);
  const [blocks, setBlocks] = useState<CalendarBlockRead[]>([]);
  const [customerMap, setCustomerMap] = useState<Record<string, string>>({});
  const [recurringOffDays, setRecurringOffDays] = useState<number[]>([]);
  const [detailBooking, setDetailBooking] = useState<BookingRead | null>(null);
  const initialLoaded = useRef(false);
  const currentYear = useRef(year);
  const currentMonth = useRef(month);

  async function load(y = currentYear.current, m = currentMonth.current) {
    const start = toLocalDateStr(new Date(y, m, 1));
    const end = toLocalDateStr(new Date(y, m + 1, 0));
    const [bkRes, slRes, cuRes, meRes, blRes] = await Promise.allSettled([
      apiFetch<BookingRead[]>(`/calendars/me/bookings?start=${start}&end=${end}`),
      apiFetch<TimeSlotRead[]>("/calendars/me/time-slots"),
      apiFetch<UsersListResponse>("/users?limit=200"),
      apiFetch<UserRead>("/users/me"),
      apiFetch<CalendarBlockRead[]>(`/calendars/me/blocks?start=${start}&end=${end}`),
    ]);
    if (bkRes.status === "fulfilled") setBookings(Array.isArray(bkRes.value) ? bkRes.value : []);
    if (slRes.status === "fulfilled") setSlots(Array.isArray(slRes.value) ? slRes.value : []);
    if (blRes.status === "fulfilled") setBlocks(Array.isArray(blRes.value) ? blRes.value : []);
    if (cuRes.status === "fulfilled") {
      const map: Record<string, string> = {};
      cuRes.value.items.forEach(u => { map[u.id] = u.display_name; });
      setCustomerMap(map);
    }
    if (meRes.status === "fulfilled") setRecurringOffDays(meRes.value.recurring_off_days ?? []);
    setLoading(false);
    initialLoaded.current = true;
  }

  useFocusEffect(useCallback(() => {
    if (!initialLoaded.current) setLoading(true);
    load();
  }, []));

  function prevMonth() {
    const nm = month === 0 ? 11 : month - 1;
    const ny = month === 0 ? year - 1 : year;
    setYear(ny); setMonth(nm);
    currentYear.current = ny; currentMonth.current = nm;
    load(ny, nm);
  }
  function nextMonth() {
    const nm = month === 11 ? 0 : month + 1;
    const ny = month === 11 ? year + 1 : year;
    setYear(ny); setMonth(nm);
    currentYear.current = ny; currentMonth.current = nm;
    load(ny, nm);
  }

  // 달력 스와이프 애니메이션
  const calSlideX = useRef(new Animated.Value(0)).current;
  const prevGhostX = useRef(Animated.add(calSlideX, new Animated.Value(-SCREEN_W))).current;
  const nextGhostX = useRef(Animated.add(calSlideX, new Animated.Value(SCREEN_W))).current;
  const prevMonthRef = useRef(prevMonth);
  const nextMonthRef = useRef(nextMonth);
  const panelVisibleRef = useRef(panelVisible);
  prevMonthRef.current = prevMonth;
  nextMonthRef.current = nextMonth;
  panelVisibleRef.current = panelVisible;
  const prevY = month === 0 ? year - 1 : year;
  const prevM = month === 0 ? 11 : month - 1;
  const nextY = month === 11 ? year + 1 : year;
  const nextM = month === 11 ? 0 : month + 1;

  const isSwipingRef = useRef(false);
  const calendarPan = useRef(
    PanResponder.create({
      onMoveShouldSetPanResponder: (_, gs) =>
        !panelVisibleRef.current &&
        !isSwipingRef.current &&
        Math.abs(gs.dx) > 12 &&
        Math.abs(gs.dx) > Math.abs(gs.dy) * 1.5,
      onPanResponderMove: (_, gs) => { calSlideX.setValue(gs.dx * 0.92); },
      onPanResponderRelease: (_, gs) => {
        if (gs.dx > 60) {
          isSwipingRef.current = true;
          Animated.timing(calSlideX, { toValue: SCREEN_W, duration: 180, useNativeDriver: true })
            .start(() => { prevMonthRef.current(); calSlideX.setValue(0); isSwipingRef.current = false; });
        } else if (gs.dx < -60) {
          isSwipingRef.current = true;
          Animated.timing(calSlideX, { toValue: -SCREEN_W, duration: 180, useNativeDriver: true })
            .start(() => { nextMonthRef.current(); calSlideX.setValue(0); isSwipingRef.current = false; });
        } else {
          Animated.spring(calSlideX, { toValue: 0, useNativeDriver: true }).start();
        }
      },
    })
  ).current;

  function openPanel(date: string) {
    setPanelExpanded(false);
    setSelectedDate(date);
    setPanelVisible(true);
    panelAnim.setValue(PANEL_H);
    Animated.spring(panelAnim, { toValue: 0, useNativeDriver: true, tension: 65, friction: 11 }).start();
  }
  function closePanel() {
    Animated.timing(panelAnim, { toValue: PANEL_H_MAX, duration: 240, useNativeDriver: true }).start(() => {
      setPanelVisible(false);
    });
  }

  function doAction(bookingId: number, action: "confirm" | "complete" | "no-show" | "decline" | "cancel" | "approve-cancel" | "reject-cancel") {
    const labels: Record<string, string> = {
      confirm: "확정", complete: "완료 처리", "no-show": "노쇼 처리",
      decline: "거절", cancel: "취소", "approve-cancel": "취소 승인", "reject-cancel": "취소 거절",
    };
    setDeclineReason("");
    setConfirm({
      title: labels[action],
      body: "진행하시겠습니까?",
      isDecline: action === "decline",
      onConfirm: async (reason?: string) => {
        await apiFetch(`/calendars/me/bookings/${bookingId}/${action}`, {
          method: "PATCH",
          body: action === "decline" ? { reason: reason || null } : undefined,
        });
        await load();
      },
    });
  }

  // 시간 휴무: 선택한 날짜에만 닫는다 (슬롯 자체를 끄면 모든 날짜에 적용되므로 쓰지 않는다)
  function deactivateSlots(ids: number[]) {
    setConfirm({
      title: "시간 휴무 처리",
      body: `${selectedDate}에만 선택한 ${ids.length}개 시간을 닫으시겠습니까?`,
      onConfirm: async () => {
        try {
          await apiFetch("/calendars/me/blocks", { method: "POST", body: { date: selectedDate, kind: "CLOSE", time_slot_ids: ids } });
        } finally {
          await load();
        }
      },
    });
  }

  function reopenSlot(blockId: number) {
    setConfirm({
      title: "시간 휴무 해제",
      body: `${selectedDate}의 이 시간을 다시 열까요?`,
      onConfirm: async () => {
        try {
          await apiFetch(`/calendars/me/blocks/${blockId}`, { method: "DELETE" });
        } finally {
          await load();
        }
      },
    });
  }

  const selectedJsDay = selectedDate ? new Date(selectedDate + "T00:00:00").getDay() : -1;
  const selectedPyDay = selectedJsDay >= 0 ? jsWeekdayToPy(selectedJsDay) : -1;
  const isSelectedRecurringOff = selectedPyDay >= 0 && recurringOffDays.includes(selectedPyDay);
  const selectedDaySlotIds = slots.filter(s => s.is_active && (s.weekdays ?? []).includes(selectedPyDay)).map(s => s.id);

  // 선택한 날짜의 블록: 임시 휴무일(하루 전체 CLOSE), 정기 휴무일 열기(OPEN), 시간 휴무(시간 지정 CLOSE)
  const dateBlocks = blocks.filter(b => coversDate(b, selectedDate));
  const holidayBlock = dateBlocks.find(b => b.kind === "CLOSE" && b.time_slot_id === null);
  const openBlocks = dateBlocks.filter(b => b.kind === "OPEN");
  const workOverrideSlotIds = new Set<number>(
    openBlocks.some(b => b.time_slot_id === null)
      ? selectedDaySlotIds
      : openBlocks.map(b => b.time_slot_id as number)
  );
  const closedSlotBlocks = new Map<number, number>(
    dateBlocks.filter(b => b.kind === "CLOSE" && b.time_slot_id !== null).map(b => [b.time_slot_id as number, b.id])
  );

  async function postBlock(body: { kind: "CLOSE" | "OPEN"; time_slot_ids?: number[]; reason?: string }) {
    await apiFetch("/calendars/me/blocks", { method: "POST", body: { date: selectedDate, ...body } });
  }
  async function deleteBlocks(ids: number[]) {
    for (const id of ids) await apiFetch(`/calendars/me/blocks/${id}`, { method: "DELETE" });
  }

  // 임시 휴무일: 정기 휴무일이 아닌 날 하루 전체 닫기
  function blockDate() {
    setConfirm({
      title: "휴무 등록",
      body: `${selectedDate}을 임시 휴무일로 등록하시겠습니까?`,
      onConfirm: async () => {
        try { await postBlock({ kind: "CLOSE", reason: "임시 휴무" }); } finally { await load(); }
      },
    });
  }

  function unblockDate() {
    if (!holidayBlock) return;
    setConfirm({
      title: "영업일 전환",
      body: `${selectedDate}의 휴무를 해제하시겠습니까?`,
      onConfirm: async () => {
        try { await deleteBlocks([holidayBlock.id]); } finally { await load(); }
      },
    });
  }

  // 정기 휴무일 중 이 날짜만 하루 전체 영업
  function overrideDay() {
    if (selectedDaySlotIds.length === 0) { setInfoMsg("타임슬롯이 없습니다."); return; }
    setConfirm({
      title: "이번만 전체 영업",
      body: `${selectedDate}의 모든 시간(${selectedDaySlotIds.length}개)을 활성화하시겠습니까?`,
      onConfirm: async () => {
        try { await postBlock({ kind: "OPEN" }); } finally { await load(); }
      },
    });
  }

  function restoreRecurring() {
    if (openBlocks.length === 0) return;
    setConfirm({
      title: "전체 복원",
      body: `${selectedDate}의 활성화된 ${workOverrideSlotIds.size}개 시간을 모두 비활성화하시겠습니까?`,
      onConfirm: async () => {
        try { await deleteBlocks(openBlocks.map(b => b.id)); } finally { await load(); }
      },
    });
  }

  // 정기 휴무일 중 특정 시간만 열기/닫기: 원하는 시간을 먼저 열고, 필요 없어진 열기 블록을 지운다
  function saveActivation(toAdd: number[], toRemove: number[]) {
    setConfirm({
      title: "시간 활성화 저장",
      body: `열기: ${toAdd.length}개, 닫기: ${toRemove.length}개`,
      onConfirm: async () => {
        try {
          const desired = [...workOverrideSlotIds, ...toAdd].filter(id => !toRemove.includes(id));
          const desiredSet = new Set(desired);
          if (desired.length > 0) await postBlock({ kind: "OPEN", time_slot_ids: desired });
          await deleteBlocks(
            openBlocks.filter(b => b.time_slot_id === null || !desiredSet.has(b.time_slot_id)).map(b => b.id)
          );
        } finally {
          await load();
        }
      },
    });
  }

  const dayBookings = bookings.filter(b => b.when === selectedDate);

  if (loading) {
    return <View style={{ flex: 1, alignItems: "center", justifyContent: "center" }}><ActivityIndicator size="large" color="#111715" /></View>;
  }

  if (viewMode === "timeline") {
    return (
      <TimelineView
        date={selectedDate}
        bookings={bookings}
        slots={slots}
        customerMap={customerMap}
        onAction={doAction}
        onBack={() => { setViewMode("month"); openPanel(selectedDate); }}
      />
    );
  }

  async function runConfirm() {
    if (!confirm) return;
    setConfirmLoading(true);
    try {
      await confirm.onConfirm(declineReason || undefined);
    } catch (e: unknown) {
      setInfoMsg(e instanceof Error ? e.message : "처리 실패");
    } finally {
      setConfirm(null);
      setDeclineReason("");
      setConfirmLoading(false);
    }
  }

  return (
    <View style={{ flex: 1, backgroundColor: "#fff" }}>
      {/* 확인 모달 */}
      <Modal visible={confirm !== null} transparent animationType="fade">
        <View style={cm.backdrop}>
          <View style={cm.sheet}>
            <Text style={cm.title}>{confirm?.title}</Text>
            {confirm?.isDecline ? (
              <>
                <Text style={cm.reasonLabel}>거절 사유 (선택)</Text>
                <TextInput
                  style={cm.reasonInput}
                  placeholder="사유를 입력하세요..."
                  value={declineReason}
                  onChangeText={setDeclineReason}
                  multiline
                  numberOfLines={3}
                />
              </>
            ) : (
              <Text style={cm.body}>{confirm?.body}</Text>
            )}
            <View style={cm.btnRow}>
              <Pressable style={[cm.btn, cm.cancelBtn]} onPress={() => { setConfirm(null); setDeclineReason(""); }} disabled={confirmLoading}>
                <Text style={cm.cancelTxt}>취소</Text>
              </Pressable>
              <Pressable style={[cm.btn, confirm?.isDecline ? cm.declineOkBtn : cm.okBtn]} onPress={runConfirm} disabled={confirmLoading}>
                {confirmLoading ? <ActivityIndicator color="#fff" size="small" /> : <Text style={cm.okTxt}>{confirm?.isDecline ? "거절 확정" : "확인"}</Text>}
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
      {/* 안내 모달 */}
      <Modal visible={infoMsg !== null} transparent animationType="fade">
        <View style={cm.backdrop}>
          <View style={cm.sheet}>
            <Text style={cm.body}>{infoMsg}</Text>
            <Pressable style={[cm.btn, cm.okBtn, { alignSelf: "stretch" }]} onPress={() => setInfoMsg(null)}>
              <Text style={cm.okTxt}>확인</Text>
            </Pressable>
          </View>
        </View>
      </Modal>
      <View style={s.monthNav}>
        <Pressable onPress={prevMonth} style={s.navBtn}><Text style={s.navArrow}>‹</Text></Pressable>
        <Text style={s.monthTitle}>{year}년 {MONTHS[month]}</Text>
        <Pressable onPress={nextMonth} style={s.navBtn}><Text style={s.navArrow}>›</Text></Pressable>
      </View>
      <View style={{ flex: 1, overflow: "hidden" }} {...(!panelVisible ? calendarPan.panHandlers : {})}>
        <Animated.View style={[StyleSheet.absoluteFill, { transform: [{ translateX: prevGhostX }] }]} pointerEvents="none">
          <MonthGrid year={prevY} month={prevM} bookings={bookings} blocks={blocks} selectedDate={selectedDate} onSelect={openPanel} customerMap={customerMap} recurringOffDays={recurringOffDays} slots={slots} />
        </Animated.View>
        <Animated.View style={[StyleSheet.absoluteFill, { transform: [{ translateX: nextGhostX }] }]} pointerEvents="none">
          <MonthGrid year={nextY} month={nextM} bookings={bookings} blocks={blocks} selectedDate={selectedDate} onSelect={openPanel} customerMap={customerMap} recurringOffDays={recurringOffDays} slots={slots} />
        </Animated.View>
        <Animated.View style={{ flex: 1, transform: [{ translateX: calSlideX }] }}>
          <MonthGrid year={year} month={month} bookings={bookings} blocks={blocks} selectedDate={selectedDate} onSelect={openPanel} customerMap={customerMap} recurringOffDays={recurringOffDays} slots={slots} />
        </Animated.View>
      </View>

      <BookingDetailModal
        visible={detailBooking !== null}
        booking={detailBooking}
        slots={slots}
        customerMap={customerMap}
        onClose={() => setDetailBooking(null)}
        onAction={(id, action) => { setDetailBooking(null); doAction(id, action); }}
      />

      {panelVisible && (
        <Animated.View style={[s.panelOverlay, panelExpanded && { height: PANEL_H_MAX }, { transform: [{ translateY: panelAnim }] }]}>
          <DayPanel
            expanded={panelExpanded}
            onExpand={setPanelExpanded}
            date={selectedDate}
            bookings={dayBookings}
            slots={slots}
            customerMap={customerMap}
            isHoliday={!!holidayBlock}
            isRecurringOff={isSelectedRecurringOff}
            workOverrideSlotIds={workOverrideSlotIds}
            closedSlotBlocks={closedSlotBlocks}
            onAction={doAction}
            onBlockDate={blockDate}
            onUnblockDate={unblockDate}
            onOverrideDay={overrideDay}
            onRestoreRecurring={restoreRecurring}
            onDeactivateSlots={deactivateSlots}
            onReopenSlot={reopenSlot}
            onSaveActivation={saveActivation}
            onClose={closePanel}
            onTimeline={() => { closePanel(); setTimeout(() => setViewMode("timeline"), 260); }}
            onSelectBooking={(b) => { closePanel(); setTimeout(() => setDetailBooking(b), 260); }}
          />
        </Animated.View>
      )}
    </View>
  );
}

const s = StyleSheet.create({
  monthNav: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 20, paddingVertical: 16 },
  monthTitle: { fontSize: 18, fontFamily: "NotoSansKR_700Bold", color: "#111715" },
  navBtn: { padding: 8 },
  navArrow: { fontSize: 24, fontFamily: "NotoSansKR_400Regular", color: "#55605a", lineHeight: 30 },
  panelOverlay: { position: "absolute", bottom: 0, left: 0, right: 0, height: PANEL_H },
});

// 예약 상세 모달
function BookingDetailModal({ visible, booking, slots, customerMap, onClose, onAction }: {
  visible: boolean;
  booking: BookingRead | null;
  slots: TimeSlotRead[];
  customerMap: Record<string, string>;
  onClose: () => void;
  onAction: (id: number, action: "confirm" | "complete" | "no-show" | "decline" | "cancel" | "approve-cancel" | "reject-cancel") => void;
}) {
  if (!booking) return null;
  const today = toLocalDateStr();
  const slot = booking.start_time && booking.end_time ? { start_time: booking.start_time, end_time: booking.end_time } : null;
  const customerName = customerMap[booking.guest_id] ?? booking.guest_id.slice(0, 8);
  const sc = STATUS_COLOR[booking.status] ?? "#6b7872";

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet">
      <View style={bd.container}>
        <View style={bd.header}>
          <Text style={bd.title}>예약 상세</Text>
          <Pressable onPress={onClose} style={bd.closeBtn}>
            <Text style={bd.closeTxt}>✕</Text>
          </Pressable>
        </View>

        <ScrollView>
          <View style={bd.card}>
            <BdRow label="고객" value={customerName} />
            <BdRow label="날짜" value={booking.when} />
            {slot && <BdRow label="시간" value={`${fmtTime(slot.start_time)} ~ ${fmtTime(slot.end_time)}`} />}
            <BdRow label="수업 주제" value={booking.topic ?? "-"} />
            <BdRow label="종류" value={booking.type === "LESSON" ? "레슨" : booking.type} />
            <BdRow label="상태" value={STATUS_LABEL[booking.status] ?? booking.status} valueColor={sc} />
            {booking.description ? <BdRow label="메모" value={booking.description} /> : null}
            {booking.cancel_reason ? <BdRow label="취소 사유" value={booking.cancel_reason} valueColor="#a32116" /> : null}
          </View>

          {booking.status === "REQUESTED" && (
            <View style={bd.actions}>
              {booking.when > today && (
                <Pressable style={[bd.btn, { backgroundColor: "#55605a" }]} onPress={() => onAction(booking.id, "confirm")}>
                  <Text style={bd.btnTxt}>확정</Text>
                </Pressable>
              )}
              <Pressable style={[bd.btn, { backgroundColor: "#6b7872" }]} onPress={() => onAction(booking.id, "decline")}>
                <Text style={bd.btnTxt}>거절</Text>
              </Pressable>
            </View>
          )}
          {booking.status === "CANCEL_REQUESTED" && (
            <View>
              <Text style={bd.cancelReqTxt}>고객이 취소를 신청했습니다</Text>
              <View style={bd.actions}>
                <Pressable style={[bd.btn, { backgroundColor: "#a32116" }]} onPress={() => onAction(booking.id, "approve-cancel")}>
                  <Text style={bd.btnTxt}>취소 승인</Text>
                </Pressable>
                <Pressable style={[bd.btn, { backgroundColor: "#55605a" }]} onPress={() => onAction(booking.id, "reject-cancel")}>
                  <Text style={bd.btnTxt}>취소 거절</Text>
                </Pressable>
              </View>
            </View>
          )}
          {booking.status === "CONFIRMED" && booking.when <= today && (
            <View style={bd.actions}>
              <Pressable style={[bd.btn, { backgroundColor: "#111715" }]} onPress={() => onAction(booking.id, "complete")}>
                <Text style={bd.btnTxt}>완료 처리</Text>
              </Pressable>
              <Pressable style={[bd.btn, { backgroundColor: "#a32116" }]} onPress={() => onAction(booking.id, "no-show")}>
                <Text style={bd.btnTxt}>노쇼</Text>
              </Pressable>
            </View>
          )}
        </ScrollView>
      </View>
    </Modal>
  );
}

function BdRow({ label, value, valueColor }: { label: string; value: string; valueColor?: string }) {
  return (
    <View style={bd.row}>
      <Text style={bd.rowLabel}>{label}</Text>
      <Text style={[bd.rowValue, valueColor ? { color: valueColor } : null]}>{value}</Text>
    </View>
  );
}

const bd = StyleSheet.create({
  container: { flex: 1, backgroundColor: "#fff", padding: 24 },
  header: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 20 },
  title: { fontSize: 20, fontFamily: "NotoSansKR_700Bold", color: "#111715" },
  closeBtn: { padding: 4 },
  closeTxt: { fontSize: 18, fontFamily: "NotoSansKR_400Regular", color: "#6b7872" },
  card: { backgroundColor: "#eef2ec", borderRadius: 12, paddingHorizontal: 16, marginBottom: 16 },
  row: { flexDirection: "row", paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: "#f4f6f4" },
  rowLabel: { width: 80, fontSize: 13, fontFamily: "NotoSansKR_400Regular", color: "#55605a" },
  rowValue: { flex: 1, fontSize: 14, fontFamily: "NotoSansKR_500Medium", color: "#111715" },
  actions: { flexDirection: "row", gap: 10, marginBottom: 12 },
  btn: { flex: 1, padding: 16, borderRadius: 12, alignItems: "center" },
  btnTxt: { color: "#fff", fontFamily: "NotoSansKR_700Bold", fontSize: 15 },
  cancelReqTxt: { fontSize: 13, color: "#8a4200", fontFamily: "NotoSansKR_500Medium", marginBottom: 8, textAlign: "center" },
});

const cm = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: "rgba(0,0,0,0.45)", alignItems: "center", justifyContent: "center" },
  sheet: { backgroundColor: "#fff", borderRadius: 16, padding: 24, width: 320, gap: 12 },
  title: { fontSize: 16, fontFamily: "NotoSansKR_700Bold", color: "#111715", textAlign: "center" },
  body: { fontSize: 14, fontFamily: "NotoSansKR_400Regular", color: "#55605a", textAlign: "center", lineHeight: 21 },
  reasonLabel: { fontSize: 13, fontFamily: "NotoSansKR_500Medium", color: "#55605a" },
  reasonInput: { borderWidth: 1, borderColor: "#dde2de", borderRadius: 10, padding: 12, fontSize: 14, fontFamily: "NotoSansKR_400Regular", color: "#111715", minHeight: 80, textAlignVertical: "top" },
  btnRow: { flexDirection: "row", gap: 10, marginTop: 4 },
  btn: { flex: 1, paddingVertical: 12, borderRadius: 10, alignItems: "center" },
  cancelBtn: { backgroundColor: "#f4f6f4" },
  cancelTxt: { color: "#55605a", fontFamily: "NotoSansKR_500Medium", fontSize: 14 },
  okBtn: { backgroundColor: "#55605a" },
  declineOkBtn: { backgroundColor: "#a32116" },
  okTxt: { color: "#fff", fontFamily: "NotoSansKR_700Bold", fontSize: 14 },
});
