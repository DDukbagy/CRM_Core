// 오늘 일정: 오늘의 레슨을 시간순으로. 다음 레슨을 크게 보여 주고 거기서 완료·노쇼를 처리한다
import { useCallback, useState } from "react";
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from "react-native";
import { Stack, useFocusEffect, useRouter } from "expo-router";
import { apiFetch } from "@/lib/api";
import { appAlert } from "@/lib/alert";
import { toLocalDateStr } from "@/lib/bookingUtils";
import type { BookingRead, CustomerPassRead, UsersListResponse } from "@/types/api";

const STATUS: Record<string, string> = { REQUESTED: "신청 중", CONFIRMED: "확정", COMPLETED: "완료", NO_SHOW: "노쇼", CANCEL_REQUESTED: "취소 신청 중" };
const WEEKDAYS = ["일", "월", "화", "수", "목", "금", "토"];

function minutes(b: BookingRead): string {
  if (!b.start_time || !b.end_time) return "";
  const [h1, m1] = b.start_time.split(":").map(Number), [h2, m2] = b.end_time.split(":").map(Number);
  return ` · ${h2 * 60 + m2 - (h1 * 60 + m1)}분`;
}

export default function TodayScreen() {
  const router = useRouter();
  const [items, setItems] = useState<BookingRead[] | null>(null);
  const [names, setNames] = useState<Record<string, string>>({});
  const [passes, setPasses] = useState<Record<number, CustomerPassRead>>({});
  const [requests, setRequests] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const today = toLocalDateStr();
    const end = (() => { const d = new Date(); d.setDate(d.getDate() + 30); return toLocalDateStr(d); })();
    const [todayRes, futureRes, usersRes, passRes] = await Promise.allSettled([
      apiFetch<BookingRead[]>(`/calendars/me/bookings?start=${today}&end=${today}`),
      apiFetch<BookingRead[]>(`/calendars/me/bookings?start=${today}&end=${end}`),
      apiFetch<UsersListResponse>("/users?limit=200"),
      apiFetch<CustomerPassRead[]>("/passes/customer-passes"),
    ]);
    setItems(todayRes.status === "fulfilled" && Array.isArray(todayRes.value)
      ? todayRes.value.filter(b => b.status !== "CANCELLED").sort((a, b) => (a.start_time ?? "").localeCompare(b.start_time ?? ""))
      : []);
    if (futureRes.status === "fulfilled" && Array.isArray(futureRes.value)) {
      setRequests(futureRes.value.filter(b => b.status === "REQUESTED" || b.status === "CANCEL_REQUESTED").length);
    }
    if (usersRes.status === "fulfilled") setNames(Object.fromEntries(usersRes.value.items.map(u => [u.id, u.display_name])));
    if (passRes.status === "fulfilled") setPasses(Object.fromEntries((passRes.value ?? []).map(p => [p.id, p])));
    setRefreshing(false);
  }, []);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  function finish(b: BookingRead, action: "complete" | "no-show") {
    const name = names[b.guest_id] ?? "고객";
    appAlert(action === "complete" ? "완료 처리" : "노쇼 처리",
      action === "complete" ? `${name}님의 레슨을 완료 처리하고 수강권 1회를 차감합니다.` : `${name}님을 노쇼로 처리합니다. 수강권 1회가 차감됩니다.`,
      [{ text: "닫기", style: "cancel" }, {
        text: action === "complete" ? "완료" : "노쇼", style: action === "complete" ? "default" : "destructive",
        onPress: async () => {
          setBusy(true);
          try { await apiFetch(`/calendars/me/bookings/${b.id}/${action}`, { method: "PATCH" }); }
          catch (e) { appAlert("처리하지 못했습니다", e instanceof Error ? e.message : "잠시 후 다시 시도해 주세요"); }
          finally { setBusy(false); load(); }
        },
      }]);
  }

  const now = new Date();
  const nowTime = now.toTimeString().slice(0, 8);
  const list = items ?? [];
  const lessons = list.filter(b => b.status !== "REQUESTED" && b.status !== "CANCEL_REQUESTED");
  const doneCount = lessons.filter(b => b.status === "COMPLETED" || b.status === "NO_SHOW").length;
  const next = list.find(b => b.status === "CONFIRMED" && (b.end_time ?? "24") > nowTime) ?? list.find(b => b.status === "CONFIRMED") ?? null;

  return (
    <View style={s.screen}>
      <Stack.Screen options={{ title: "오늘 일정", headerBackTitle: "처리함" }} />
      <ScrollView contentContainerStyle={s.content} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); load(); }} />}>
        <Text style={s.eyebrow}>오늘</Text>
        <Text style={s.title}>{now.getMonth() + 1}월 {now.getDate()}일 {WEEKDAYS[now.getDay()]}요일</Text>
        <Text style={s.lead}>
          {items === null ? "불러오는 중" : lessons.length === 0 ? "오늘은 레슨이 없습니다" : `레슨 ${lessons.length}건 중 ${doneCount}건을 마쳤습니다`}
        </Text>

        {items === null ? <ActivityIndicator style={{ marginTop: 32 }} /> : (
          <View style={s.timeline}>
            {list.map(b => {
              const name = names[b.guest_id] ?? "알 수 없음";
              const isNext = next?.id === b.id;
              const done = b.status === "COMPLETED" || b.status === "NO_SHOW";
              const pass = b.customer_pass_id ? passes[b.customer_pass_id] : undefined;
              return (
                <View key={b.id} style={s.slot}>
                  <Text style={[s.time, isNext && s.timeOn]}>{b.start_time?.slice(0, 5) ?? ""}</Text>
                  {isNext ? (
                    <View style={[s.card, s.cardNext]}>
                      <Text style={s.nextLabel}>다음 레슨</Text>
                      <Text style={s.nextName}>{name}</Text>
                      <Text style={s.nextMeta}>
                        {b.topic ?? "레슨"}{minutes(b)}{pass ? ` · ${pass.pass_name} ${pass.sessions_remaining}회 남음` : ""}
                      </Text>
                      <View style={s.actions}>
                        <Pressable style={[s.doneBtn, busy && s.off]} onPress={() => finish(b, "complete")} disabled={busy}><Text style={s.doneTxt}>완료</Text></Pressable>
                        <Pressable style={[s.noShowBtn, busy && s.off]} onPress={() => finish(b, "no-show")} disabled={busy}><Text style={s.noShowTxt}>노쇼</Text></Pressable>
                      </View>
                    </View>
                  ) : (
                    <View style={[s.card, done ? s.cardDone : s.cardPlain]}>
                      <View style={{ flex: 1 }}>
                        <Text style={[s.name, done && s.muted]}>{name}</Text>
                        <Text style={s.meta}>{b.topic ?? "레슨"}{minutes(b)}</Text>
                        {b.status === "CONFIRMED" && (
                          <View style={s.actions}>
                            <Pressable style={[s.smallBtn, busy && s.off]} onPress={() => finish(b, "complete")} disabled={busy}><Text style={s.smallTxt}>완료</Text></Pressable>
                            <Pressable style={[s.smallBtn, busy && s.off]} onPress={() => finish(b, "no-show")} disabled={busy}><Text style={s.smallTxt}>노쇼</Text></Pressable>
                          </View>
                        )}
                      </View>
                      <Text style={s.status}>{STATUS[b.status] ?? b.status}</Text>
                    </View>
                  )}
                </View>
              );
            })}
            {requests > 0 && (
              <Pressable style={s.requests} onPress={() => router.back()}>
                <Text style={s.requestsTxt}>처리할 신청 {requests}건 확인하기</Text>
              </Pressable>
            )}
          </View>
        )}
      </ScrollView>
    </View>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: "#fff" },
  content: { padding: 20, paddingBottom: 40 },
  eyebrow: { fontSize: 13, fontFamily: "NotoSansKR_400Regular", color: "#55605a" },
  title: { fontSize: 26, lineHeight: 34, fontFamily: "NotoSansKR_700Bold", color: "#111715", letterSpacing: -0.5, marginTop: 2 },
  lead: { fontSize: 14, fontFamily: "NotoSansKR_400Regular", color: "#55605a", marginTop: 4 },
  timeline: { marginTop: 20, gap: 8 },
  slot: { flexDirection: "row", gap: 12 },
  time: { width: 44, paddingTop: 16, fontSize: 13, fontFamily: "NotoSansKR_400Regular", color: "#55605a", fontVariant: ["tabular-nums"] },
  timeOn: { fontFamily: "NotoSansKR_700Bold", color: "#111715" },
  card: { flex: 1, borderRadius: 14, padding: 16 },
  cardPlain: { flexDirection: "row", alignItems: "center", gap: 8, borderWidth: 1, borderColor: "#dde2de", paddingVertical: 12 },
  cardDone: { flexDirection: "row", alignItems: "center", gap: 8, backgroundColor: "#f4f6f4", paddingVertical: 12 },
  cardNext: { backgroundColor: "#111715" },
  name: { fontSize: 15, fontFamily: "NotoSansKR_700Bold", color: "#111715" },
  meta: { fontSize: 13, fontFamily: "NotoSansKR_400Regular", color: "#55605a", marginTop: 2 },
  muted: { color: "#55605a" },
  status: { fontSize: 12, fontFamily: "NotoSansKR_500Medium", color: "#55605a" },
  nextLabel: { fontSize: 12, fontFamily: "NotoSansKR_700Bold", color: "#c8f25c" },
  nextName: { fontSize: 18, fontFamily: "NotoSansKR_700Bold", color: "#fff", marginTop: 2 },
  nextMeta: { fontSize: 13, fontFamily: "NotoSansKR_400Regular", color: "#cdd3cf", marginTop: 2 },
  actions: { flexDirection: "row", gap: 8, marginTop: 12 },
  doneBtn: { height: 36, paddingHorizontal: 20, borderRadius: 8, backgroundColor: "#c8f25c", alignItems: "center", justifyContent: "center" },
  doneTxt: { fontSize: 14, fontFamily: "NotoSansKR_700Bold", color: "#111715" },
  noShowBtn: { height: 36, paddingHorizontal: 16, borderRadius: 8, borderWidth: 1, borderColor: "#6b7872", alignItems: "center", justifyContent: "center" },
  noShowTxt: { fontSize: 14, fontFamily: "NotoSansKR_400Regular", color: "#fff" },
  smallBtn: { height: 32, paddingHorizontal: 12, borderRadius: 8, borderWidth: 1, borderColor: "#cdd3cf", alignItems: "center", justifyContent: "center" },
  smallTxt: { fontSize: 13, fontFamily: "NotoSansKR_400Regular", color: "#111715" },
  off: { opacity: 0.4 },
  requests: { marginLeft: 56, minHeight: 44, borderRadius: 14, borderWidth: 1, borderStyle: "dashed", borderColor: "#cdd3cf", justifyContent: "center", paddingHorizontal: 16 },
  requestsTxt: { fontSize: 13, fontFamily: "NotoSansKR_400Regular", color: "#55605a" },
});
