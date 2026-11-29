// 예약 탭: 내 예약 목록과 상태별 보기
import { useState, useCallback, useRef } from "react";
import { View, Text, FlatList, Pressable, ActivityIndicator, RefreshControl, StyleSheet } from "react-native";
import { appAlert } from "@/lib/alert";
import { useFocusEffect, useRouter } from "expo-router";
import { apiFetch } from "@/lib/api";
import { toLocalDateStr } from "@/lib/bookingUtils";
import type { BookingRead, BookingStatus } from "@/types/api";

const STATUS_LABEL: Record<BookingStatus, string> = {
  REQUESTED: "신청됨",
  CONFIRMED: "확정",
  CANCEL_REQUESTED: "취소 신청중",
  CANCELLED: "취소됨",
  COMPLETED: "완료",
  NO_SHOW: "노쇼",
};

const STATUS_COLOR: Record<BookingStatus, string> = {
  REQUESTED: "#8a4200",
  CONFIRMED: "#111715",
  CANCEL_REQUESTED: "#8a4200",
  CANCELLED: "#a32116",
  COMPLETED: "#55605a",
  NO_SHOW: "#a32116",
};

type TabType = "upcoming" | "past";

export default function BookingsScreen() {
  const router = useRouter();
  const [bookings, setBookings] = useState<BookingRead[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [tab, setTab] = useState<TabType>("upcoming");
  const initialLoaded = useRef(false);

  async function load() {
    try {
      const data = await apiFetch<BookingRead[]>("/bookings/me");
      setBookings(Array.isArray(data) ? data : []);
    } catch {
    } finally {
      setLoading(false);
      setRefreshing(false);
      initialLoaded.current = true;
    }
  }

  useFocusEffect(useCallback(() => {
    if (!initialLoaded.current) setLoading(true);
    load();
  }, []));

  function handleBookingAction(id: number, isWithdraw: boolean) {
    const title = isWithdraw ? "신청 철회" : "예약 취소";
    const confirmText = isWithdraw ? "철회" : "취소 신청";
    const endpoint = isWithdraw ? `/bookings/${id}/withdraw` : `/bookings/${id}/cancel`;
    const errorMsg = isWithdraw ? "철회에 실패했습니다." : "취소 신청에 실패했습니다.";
    appAlert(title, isWithdraw ? "예약 신청을 철회하시겠습니까?" : "취소를 신청하시겠습니까?", [
      { text: "아니오", style: "cancel" },
      {
        text: confirmText, style: "destructive",
        onPress: async () => {
          try {
            await apiFetch(endpoint, { method: "PATCH" });
            load();
          } catch {
            appAlert("오류", errorMsg);
          }
        },
      },
    ]);
  }

  const TERMINAL = ["CANCELLED", "COMPLETED", "NO_SHOW"];
  const upcoming = bookings
    .filter(b => !TERMINAL.includes(b.status))
    .sort((a, b) => a.when.localeCompare(b.when));
  const past = bookings
    .filter(b => TERMINAL.includes(b.status))
    .sort((a, b) => b.when.localeCompare(a.when));

  const list = tab === "upcoming" ? upcoming : past;

  if (loading) return <View style={s.center}><ActivityIndicator size="large" /></View>;

  return (
    <View style={{ flex: 1, backgroundColor: "#eef2ec" }}>
      {/* 헤더 */}
      <View style={s.header}>
        <Pressable onPress={() => router.back()} style={s.backBtn}>
          <Text style={s.backTxt}>‹ 뒤로</Text>
        </Pressable>
        <Text style={s.headerTitle}>예약 목록</Text>
        <View style={{ width: 60 }} />
      </View>
      {/* 탭 */}
      <View style={s.tabs}>
        <Pressable style={[s.tabBtn, tab === "upcoming" && s.tabBtnActive]} onPress={() => setTab("upcoming")}>
          <Text style={[s.tabTxt, tab === "upcoming" && s.tabTxtActive]}>
            예정 ({upcoming.length})
          </Text>
        </Pressable>
        <Pressable style={[s.tabBtn, tab === "past" && s.tabBtnActive]} onPress={() => setTab("past")}>
          <Text style={[s.tabTxt, tab === "past" && s.tabTxtActive]}>
            지난 예약 ({past.length})
          </Text>
        </Pressable>
      </View>

      <FlatList
        data={list}
        keyExtractor={b => String(b.id)}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); load(); }} />}
        contentContainerStyle={list.length === 0 ? s.emptyContainer : { padding: 16, gap: 10 }}
        ListEmptyComponent={
          <View style={s.emptyBox}>
            <Text style={s.emptyText}>{tab === "upcoming" ? "예정된 예약이 없습니다" : "지난 예약이 없습니다"}</Text>
          </View>
        }
        renderItem={({ item: b }) => {
          const color = STATUS_COLOR[b.status] ?? "#55605a";
          // 신청 철회·취소 신청은 수업 전날까지만 된다 (서버 규칙과 같다. 당일·지난 날짜에는 버튼을 숨긴다)
          const beforeLessonDay = b.when > toLocalDateStr();
          const canCancel = b.status === "CONFIRMED" && beforeLessonDay;
          const canWithdraw = b.status === "REQUESTED" && beforeLessonDay;

          return (
            <View style={s.card}>
              <View style={s.cardTop}>
                <View>
                  <Text style={s.when}>{b.when}</Text>
                  <Text style={s.topic}>{b.topic ?? "레슨"}</Text>
                </View>
                <View style={[s.badge, { backgroundColor: color + "20" }]}>
                  <Text style={[s.badgeText, { color }]}>{STATUS_LABEL[b.status] ?? b.status}</Text>
                </View>
              </View>

              {b.description ? <Text style={s.desc}>{b.description}</Text> : null}
              {b.cancel_reason ? (
                <Text style={s.cancelReason}>취소 사유: {b.cancel_reason}</Text>
              ) : null}

              {(canCancel || canWithdraw) && (
                <Pressable
                  style={s.cancelBtn}
                  onPress={() => handleBookingAction(b.id, canWithdraw)}
                >
                  <Text style={s.cancelBtnText}>{canWithdraw ? "신청 철회" : "취소 신청"}</Text>
                </Pressable>
              )}
            </View>
          );
        }}
      />
    </View>
  );
}

const s = StyleSheet.create({
  center: { flex: 1, alignItems: "center", justifyContent: "center" },
  header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 16, paddingVertical: 12, backgroundColor: "#fff", borderBottomWidth: 1, borderBottomColor: "#f4f6f4" },
  backBtn: { width: 60 },
  backTxt: { fontSize: 15, color: "#55605a", fontFamily: "NotoSansKR_500Medium" },
  headerTitle: { fontSize: 16, fontFamily: "NotoSansKR_700Bold", color: "#111715" },
  tabs: { flexDirection: "row", backgroundColor: "#fff", borderBottomWidth: 1, borderBottomColor: "#dde2de" },
  tabBtn: { flex: 1, paddingVertical: 16, alignItems: "center" },
  tabBtnActive: { borderBottomWidth: 2, borderBottomColor: "#111715" },
  tabTxt: { fontSize: 14, fontFamily: "NotoSansKR_500Medium", color: "#6b7872" },
  tabTxtActive: { color: "#111715" },
  emptyContainer: { flex: 1 },
  emptyBox: { flex: 1, alignItems: "center", justifyContent: "center", paddingTop: 80 },
  emptyText: { fontSize: 14, fontFamily: "NotoSansKR_400Regular", color: "#6b7872" },
  card: {
    backgroundColor: "#fff", borderRadius: 12, padding: 16,
    elevation: 1, shadowColor: "#000", shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.06, shadowRadius: 3,
  },
  cardTop: { flexDirection: "row", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 6 },
  when: { fontSize: 13, fontFamily: "NotoSansKR_400Regular", color: "#55605a", marginBottom: 2 },
  topic: { fontSize: 16, fontFamily: "NotoSansKR_700Bold", color: "#111715" },
  badge: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 10 },
  badgeText: { fontSize: 12, fontFamily: "NotoSansKR_700Bold" },
  desc: { fontSize: 13, fontFamily: "NotoSansKR_400Regular", color: "#55605a", marginTop: 4 },
  cancelReason: { fontSize: 12, fontFamily: "NotoSansKR_400Regular", color: "#a32116", marginTop: 4 },
  cancelBtn: {
    marginTop: 12, paddingVertical: 8, borderRadius: 8,
    borderWidth: 1, borderColor: "#a32116", alignItems: "center",
  },
  cancelBtnText: { fontSize: 13, fontFamily: "NotoSansKR_500Medium", color: "#a32116" },
});
