// 신청 상세: 예약 신청은 수업 내용을 골라 확정하거나 사유를 골라 거절, 취소 신청은 승인하거나 예약 유지
// 판단에 필요한 것(희망 일시, 그 예약의 수강권과 남은 횟수, 지난 레슨, 고객 메모)을 한 화면에 모은다
import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { apiFetch } from "@/lib/api";
import { appAlert } from "@/lib/alert";
import { toLocalDateStr } from "@/lib/bookingUtils";
import { lessonLine } from "@/lib/lessonText";
import type { BookingRead, CustomerPassRead, UserRead } from "@/types/api";

const LESSON_TYPES = ["드라이버", "아이언샷", "어프로치", "퍼팅", "벙커샷", "코스레슨", "체력훈련", "기타"];
const DECLINE_REASONS = ["일정 불가", "해당 시간 마감", "레슨 종류 불일치", "기타"];

function daysFromToday(n: number): string {
  const d = new Date(); d.setDate(d.getDate() + n); return toLocalDateStr(d);
}

export default function RequestDetailScreen() {
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const [booking, setBooking] = useState<BookingRead | null>(null);
  const [customer, setCustomer] = useState<UserRead | null>(null);
  const [pass, setPass] = useState<CustomerPassRead | null>(null);
  const [lastLesson, setLastLesson] = useState<BookingRead | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "gone" | "error">("loading");
  const [topic, setTopic] = useState("");
  const [topicCustom, setTopicCustom] = useState("");
  const [declining, setDeclining] = useState(false);
  const [reason, setReason] = useState("");
  const [reasonCustom, setReasonCustom] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      // 예약 한 건만 읽는 주소가 없어 내 캘린더의 예약(지난 90일 ~ 앞으로 30일)에서 찾는다. 지난 레슨도 여기서 고른다
      const all = await apiFetch<BookingRead[]>(`/calendars/me/bookings?start=${daysFromToday(-90)}&end=${daysFromToday(30)}`);
      const found = (Array.isArray(all) ? all : []).find(b => String(b.id) === String(id));
      if (!found || (found.status !== "REQUESTED" && found.status !== "CANCEL_REQUESTED")) { setState("gone"); return; }
      setBooking(found);
      setLastLesson(
        all.filter(b => b.guest_id === found.guest_id && b.status === "COMPLETED")
          .sort((a, b) => b.when.localeCompare(a.when) || (b.start_time ?? "").localeCompare(a.start_time ?? ""))[0] ?? null,
      );
      const [user, passes] = await Promise.allSettled([
        apiFetch<UserRead>(`/users/${found.guest_id}`),
        apiFetch<CustomerPassRead[]>("/passes/customer-passes"),
      ]);
      if (user.status === "fulfilled") setCustomer(user.value);
      if (passes.status === "fulfilled") setPass((passes.value ?? []).find(p => p.id === found.customer_pass_id) ?? null);
      setState("ready");
    } catch { setState("error"); }
  }, [id]);
  useEffect(() => { load(); }, [load]);

  async function act(path: string, body: object | undefined, done: string) {
    if (!booking) return;
    setBusy(true);
    try {
      await apiFetch(`/calendars/me/bookings/${booking.id}/${path}`, { method: "PATCH", body });
      appAlert("처리 완료", done);
      router.back();
    } catch (e) {
      appAlert("처리하지 못했습니다", e instanceof Error ? e.message : "잠시 후 다시 시도해 주세요");
      load();  // 그사이 상태가 바뀌었을 수 있다
    } finally { setBusy(false); }
  }

  if (state !== "ready" || !booking) {
    return (
      <View style={s.center}>
        <Stack.Screen options={{ title: "신청" }} />
        {state === "loading" ? <ActivityIndicator /> : (
          <>
            <Text style={s.centerText}>{state === "gone" ? "이미 처리됐거나 찾을 수 없는 신청입니다" : "신청을 불러오지 못했습니다"}</Text>
            <Pressable style={s.quietBtn} onPress={() => (state === "gone" ? router.back() : (setState("loading"), load()))}>
              <Text style={s.quietTxt}>{state === "gone" ? "돌아가기" : "다시 시도"}</Text>
            </Pressable>
          </>
        )}
      </View>
    );
  }

  const isRequest = booking.status === "REQUESTED";
  const canConfirm = booking.when > toLocalDateStr();  // 확정은 수업 전날까지 (서버 규칙과 같다)
  const name = customer?.display_name ?? "고객";
  const chosenTopic = topic === "기타" ? (topicCustom.trim() || "기타") : topic;
  const chosenReason = reason === "기타" ? (reasonCustom.trim() || "기타") : reason;
  const memo = isRequest ? booking.description : booking.cancel_reason;

  return (
    <View style={s.screen}>
      <Stack.Screen options={{ title: "신청", headerBackTitle: "처리함" }} />
      <ScrollView contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">
        <Text style={[s.kind, !isRequest && s.kindCancel]}>{isRequest ? "예약 신청" : "취소 신청"}</Text>
        <View style={s.nameRow}>
          <Text style={s.name}>{name}</Text>
          <Pressable onPress={() => router.push(`/customer/${booking.guest_id}` as never)} hitSlop={8}>
            <Text style={s.link}>고객 정보</Text>
          </Pressable>
        </View>

        <View style={s.card}>
          <Row label={isRequest ? "희망 일시" : "예약 일시"} value={lessonLine(booking)} />
          <Row label="수강권" value={pass ? `${pass.pass_name} · ${pass.sessions_remaining}회 남음` : "확인할 수 없음"} line />
          <Row label="지난 레슨" value={lastLesson ? `${lessonLine(lastLesson).split(" ").slice(0, 2).join(" ")} · ${lastLesson.topic ?? "레슨"}` : "없음"} line />
        </View>

        <Text style={s.label}>{isRequest ? "고객 메모" : "취소 사유"}</Text>
        <View style={s.memo}><Text style={[s.memoTxt, !memo && s.memoEmpty]}>{memo || "적은 내용이 없습니다"}</Text></View>

        {isRequest && !declining && (
          <>
            <Text style={s.label}>수업 내용 (확정할 때 기록됩니다)</Text>
            <View style={s.chips}>
              {LESSON_TYPES.map(t => (
                <Pressable key={t} style={[s.chip, topic === t && s.chipOn]} onPress={() => setTopic(t)} disabled={busy}>
                  <Text style={[s.chipTxt, topic === t && s.chipTxtOn]}>{t}</Text>
                </Pressable>
              ))}
            </View>
            {topic === "기타" && <TextInput style={s.input} value={topicCustom} onChangeText={setTopicCustom} placeholder="수업 내용" maxLength={200} />}
            {!canConfirm && <Text style={s.notice}>수업 당일이거나 지난 신청은 확정할 수 없습니다. 거절만 할 수 있습니다</Text>}
          </>
        )}
        {isRequest && declining && (
          <>
            <Text style={s.label}>거절 사유 (고객에게 전달됩니다)</Text>
            <View style={s.chips}>
              {DECLINE_REASONS.map(r => (
                <Pressable key={r} style={[s.chip, reason === r && s.chipOn]} onPress={() => setReason(r)} disabled={busy}>
                  <Text style={[s.chipTxt, reason === r && s.chipTxtOn]}>{r}</Text>
                </Pressable>
              ))}
            </View>
            {reason === "기타" && <TextInput style={s.input} value={reasonCustom} onChangeText={setReasonCustom} placeholder="사유" maxLength={300} />}
          </>
        )}
      </ScrollView>

      <View style={s.footer}>
        {isRequest && !declining && (
          <>
            <Pressable style={s.quietBtn} onPress={() => setDeclining(true)} disabled={busy}><Text style={s.quietTxt}>거절</Text></Pressable>
            <Pressable
              style={[s.primaryBtn, (!topic || !canConfirm || busy) && s.off]} disabled={!topic || !canConfirm || busy}
              onPress={() => act("confirm", { topic: chosenTopic }, `${name}님의 예약을 확정했습니다.`)}
            >
              {busy ? <ActivityIndicator color="#fff" /> : <Text style={s.primaryTxt} numberOfLines={1}>{topic && canConfirm ? `${chosenTopic}(으)로 예약 확정` : "예약 확정"}</Text>}
            </Pressable>
          </>
        )}
        {isRequest && declining && (
          <>
            <Pressable style={s.quietBtn} onPress={() => { setDeclining(false); setReason(""); }} disabled={busy}><Text style={s.quietTxt}>돌아가기</Text></Pressable>
            <Pressable
              style={[s.primaryBtn, (!reason || busy) && s.off]} disabled={!reason || busy}
              onPress={() => act("decline", { reason: chosenReason }, `${name}님의 신청을 거절했습니다.`)}
            >
              {busy ? <ActivityIndicator color="#fff" /> : <Text style={s.primaryTxt}>신청 거절</Text>}
            </Pressable>
          </>
        )}
        {!isRequest && (
          <>
            <Pressable style={s.quietBtn} onPress={() => act("reject-cancel", undefined, "예약을 그대로 유지합니다.")} disabled={busy}><Text style={s.quietTxt}>예약 유지</Text></Pressable>
            <Pressable style={[s.primaryBtn, busy && s.off]} disabled={busy} onPress={() => act("approve-cancel", undefined, `${name}님의 예약을 취소했습니다.`)}>
              {busy ? <ActivityIndicator color="#fff" /> : <Text style={s.primaryTxt}>취소 승인</Text>}
            </Pressable>
          </>
        )}
      </View>
    </View>
  );
}

function Row({ label, value, line }: { label: string; value: string; line?: boolean }) {
  return (
    <View style={[s.row, line && s.rowLine]}>
      <Text style={s.rowLabel}>{label}</Text>
      <Text style={s.rowValue} numberOfLines={2}>{value}</Text>
    </View>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: "#fff" },
  center: { flex: 1, alignItems: "center", justifyContent: "center", gap: 16, padding: 24, backgroundColor: "#fff" },
  centerText: { fontSize: 14, fontFamily: "NotoSansKR_400Regular", color: "#55605a" },
  content: { padding: 20, paddingBottom: 32 },
  kind: { fontSize: 12, fontFamily: "NotoSansKR_500Medium", color: "#8a4200" },
  kindCancel: { color: "#a32116" },
  nameRow: { flexDirection: "row", alignItems: "flex-end", justifyContent: "space-between", marginTop: 2, marginBottom: 20 },
  name: { fontSize: 28, lineHeight: 36, fontFamily: "NotoSansKR_700Bold", color: "#111715", letterSpacing: -0.5 },
  link: { fontSize: 14, fontFamily: "NotoSansKR_500Medium", color: "#111715", textDecorationLine: "underline", marginBottom: 6 },
  card: { borderWidth: 1, borderColor: "#dde2de", borderRadius: 14, paddingHorizontal: 16 },
  row: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 16, minHeight: 48, paddingVertical: 12 },
  rowLine: { borderTopWidth: 1, borderTopColor: "#eef1ee" },
  rowLabel: { fontSize: 14, fontFamily: "NotoSansKR_400Regular", color: "#55605a" },
  rowValue: { flexShrink: 1, fontSize: 14, fontFamily: "NotoSansKR_500Medium", color: "#111715", textAlign: "right", fontVariant: ["tabular-nums"] },
  label: { fontSize: 13, fontFamily: "NotoSansKR_400Regular", color: "#55605a", marginTop: 24, marginBottom: 8 },
  memo: { backgroundColor: "#f4f6f4", borderRadius: 12, paddingHorizontal: 16, paddingVertical: 12 },
  memoTxt: { fontSize: 14, lineHeight: 21, fontFamily: "NotoSansKR_400Regular", color: "#111715" },
  memoEmpty: { color: "#6b7872" },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  chip: { height: 36, paddingHorizontal: 16, borderRadius: 18, borderWidth: 1, borderColor: "#cdd3cf", alignItems: "center", justifyContent: "center", backgroundColor: "#fff" },
  chipOn: { backgroundColor: "#c8f25c", borderColor: "#111715" },
  chipTxt: { fontSize: 14, fontFamily: "NotoSansKR_400Regular", color: "#111715" },
  chipTxtOn: { fontFamily: "NotoSansKR_700Bold" },
  input: { marginTop: 12, height: 44, borderWidth: 1, borderColor: "#cdd3cf", borderRadius: 10, paddingHorizontal: 12, fontSize: 14, fontFamily: "NotoSansKR_400Regular", color: "#111715" },
  notice: { marginTop: 12, fontSize: 13, lineHeight: 19, fontFamily: "NotoSansKR_400Regular", color: "#8a4200" },
  footer: { flexDirection: "row", gap: 8, paddingHorizontal: 20, paddingTop: 12, paddingBottom: 24, borderTopWidth: 1, borderTopColor: "#dde2de", backgroundColor: "#fff" },
  primaryBtn: { flex: 1, height: 48, borderRadius: 10, backgroundColor: "#111715", alignItems: "center", justifyContent: "center", paddingHorizontal: 12 },
  primaryTxt: { fontSize: 15, fontFamily: "NotoSansKR_500Medium", color: "#fff" },
  quietBtn: { height: 48, paddingHorizontal: 24, borderRadius: 10, borderWidth: 1, borderColor: "#cdd3cf", alignItems: "center", justifyContent: "center", backgroundColor: "#fff" },
  quietTxt: { fontSize: 15, fontFamily: "NotoSansKR_400Regular", color: "#111715" },
  off: { opacity: 0.35 },
});
