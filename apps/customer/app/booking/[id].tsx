// 예약 상세 화면
import { useEffect, useState } from "react";
import { View, Text, ScrollView, Pressable, ActivityIndicator, StyleSheet } from "react-native";
import { appAlert } from "@/lib/alert";
import { useLocalSearchParams, useRouter } from "expo-router";
// SDK 54부터 cacheDirectory·downloadAsync 등 기존 API는 legacy 경로에 있다
import * as FileSystem from "expo-file-system/legacy";
import * as Sharing from "expo-sharing";
import { apiFetch } from "@/lib/api";
import { toLocalDateStr } from "@/lib/bookingUtils";
import { supabase } from "@/lib/supabase";
import { config } from "@/lib/config";
import type { BookingRead } from "@/types/api";

const statusLabel: Record<string, string> = {
  REQUESTED: "신청됨",
  CONFIRMED: "확정",
  CANCELLED: "취소됨",
  COMPLETED: "완료",
};

const statusColor: Record<string, string> = {
  REQUESTED: "#8a4200",
  CONFIRMED: "#111715",
  CANCELLED: "#a32116",
  COMPLETED: "#55605a",
};

export default function BookingDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const [booking, setBooking] = useState<BookingRead | null>(null);
  const [loading, setLoading] = useState(true);
  const [downloading, setDownloading] = useState(false);

  useEffect(() => {
    apiFetch<BookingRead[]>("/bookings/me")
      .then((list) => {
        const found = (Array.isArray(list) ? list : []).find((b) => String(b.id) === id);
        setBooking(found ?? null);
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [id]);

  async function handleCancel() {
    appAlert("예약 취소", "확정된 예약을 취소하시겠습니까?", [
      { text: "아니오", style: "cancel" },
      {
        text: "취소",
        style: "destructive",
        onPress: async () => {
          try {
            await apiFetch(`/bookings/${id}/cancel`, { method: "PATCH" });
            appAlert("완료", "예약이 취소되었습니다.");
            router.back();
          } catch (e: any) {
            appAlert("오류", e?.message ?? "취소 실패");
          }
        },
      },
    ]);
  }

  async function handleWithdraw() {
    appAlert("신청 철회", "예약 신청을 철회하시겠습니까?", [
      { text: "아니오", style: "cancel" },
      {
        text: "철회",
        style: "destructive",
        onPress: async () => {
          try {
            await apiFetch(`/bookings/${id}/withdraw`, { method: "PATCH" });
            appAlert("완료", "신청이 철회되었습니다.");
            router.back();
          } catch (e: any) {
            appAlert("오류", e?.message ?? "철회 실패");
          }
        },
      },
    ]);
  }

  async function handleDownloadIcs() {
    setDownloading(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) throw new Error("로그인이 필요합니다");

      const url = `${config.apiBaseUrl}/bookings/${id}/download`;
      const dest = `${FileSystem.cacheDirectory}booking_${id}.ics`;

      const result = await FileSystem.downloadAsync(url, dest, {
        headers: { Authorization: `Bearer ${session.access_token}` },
      });

      if (result.status !== 200) throw new Error("다운로드 실패");

      const canShare = await Sharing.isAvailableAsync();
      if (!canShare) {
        appAlert("알림", "이 기기에서는 공유가 지원되지 않습니다.");
        return;
      }

      await Sharing.shareAsync(result.uri, {
        mimeType: "text/calendar",
        dialogTitle: "캘린더에 추가",
        UTI: "public.calendar-event",
      });
    } catch (e: any) {
      appAlert("오류", e?.message ?? "캘린더 다운로드 실패");
    } finally {
      setDownloading(false);
    }
  }

  if (loading) {
    return <View style={s.center}><ActivityIndicator size="large" /></View>;
  }

  if (!booking) {
    return (
      <View style={s.center}>
        <Text style={{ color: "#55605a" }}>예약을 찾을 수 없습니다.</Text>
      </View>
    );
  }

  return (
    <ScrollView style={s.container}>
      {/* 상태 배너 */}
      <View style={[s.banner, { backgroundColor: statusColor[booking.status] ?? "#55605a" }]}>
        <Text style={s.bannerStatus}>{statusLabel[booking.status]}</Text>
        <Text style={s.bannerDate}>{booking.when}</Text>
      </View>

      {/* 상세 정보 */}
      <View style={s.card}>
        {booking.topic ? <DetailRow label="주제" value={booking.topic} /> : null}
        <DetailRow label="종류" value={booking.type === "LESSON" ? "레슨" : "상담"} />
        <DetailRow label="날짜" value={booking.when} />
        {booking.description ? <DetailRow label="메모" value={booking.description} /> : null}
        {booking.cancel_reason ? (
          <DetailRow label="취소 사유" value={booking.cancel_reason} valueColor="#a32116" />
        ) : null}
        <DetailRow label="예약 번호" value={`#${booking.id}`} />
        <DetailRow label="신청일" value={booking.created_at.slice(0, 10)} />
      </View>

      {/* 액션 버튼 */}
      <View style={s.actions}>
        {(booking.status === "CONFIRMED" || booking.status === "COMPLETED") && (
          <Pressable
            style={[s.btn, s.calBtn, downloading && { opacity: 0.6 }]}
            onPress={handleDownloadIcs}
            disabled={downloading}
          >
            <Text style={s.calBtnText}>
              {downloading ? "저장 중..." : "캘린더에 추가"}
            </Text>
          </Pressable>
        )}

        {/* 취소·철회는 수업 전날까지만 된다 (서버 규칙과 같다. 당일·지난 날짜에는 버튼을 숨긴다) */}
        {booking.status === "CONFIRMED" && booking.when > toLocalDateStr() && (
          <Pressable style={[s.btn, s.cancelBtn]} onPress={handleCancel}>
            <Text style={s.cancelBtnText}>예약 취소</Text>
          </Pressable>
        )}

        {booking.status === "REQUESTED" && booking.when > toLocalDateStr() && (
          <Pressable style={[s.btn, s.withdrawBtn]} onPress={handleWithdraw}>
            <Text style={s.withdrawBtnText}>신청 철회</Text>
          </Pressable>
        )}
      </View>
    </ScrollView>
  );
}

function DetailRow({
  label,
  value,
  valueColor,
}: {
  label: string;
  value: string;
  valueColor?: string;
}) {
  return (
    <View style={s.row}>
      <Text style={s.rowLabel}>{label}</Text>
      <Text style={[s.rowValue, valueColor ? { color: valueColor } : null]}>{value}</Text>
    </View>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: "#eef2ec" },
  center: { flex: 1, alignItems: "center", justifyContent: "center" },
  banner: { padding: 24, alignItems: "center" },
  bannerStatus: { color: "#fff", fontSize: 18, fontFamily: "NotoSansKR_700Bold" },
  bannerDate: { color: "rgba(255,255,255,0.85)", fontSize: 14, fontFamily: "NotoSansKR_400Regular", marginTop: 4 },
  card: { margin: 16, backgroundColor: "#fff", borderRadius: 12, overflow: "hidden", elevation: 2 },
  row: {
    flexDirection: "row",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingVertical: 16,
    borderBottomWidth: 1,
    borderBottomColor: "#f4f6f4",
  },
  rowLabel: { fontSize: 14, fontFamily: "NotoSansKR_400Regular", color: "#55605a" },
  rowValue: { fontSize: 14, color: "#111715", fontFamily: "NotoSansKR_500Medium", maxWidth: "60%", textAlign: "right" },
  actions: { marginHorizontal: 16, gap: 10 },
  btn: { padding: 16, borderRadius: 12 },
  calBtn: { backgroundColor: "#eef1ee", borderWidth: 1, borderColor: "#cdd3cf" },
  calBtnText: { color: "#55605a", textAlign: "center", fontFamily: "NotoSansKR_500Medium", fontSize: 15 },
  cancelBtn: { backgroundColor: "#fde8e6" },
  cancelBtnText: { color: "#a32116", textAlign: "center", fontFamily: "NotoSansKR_500Medium", fontSize: 15 },
  withdrawBtn: { backgroundColor: "#ffefd9" },
  withdrawBtnText: { color: "#8a4200", textAlign: "center", fontFamily: "NotoSansKR_500Medium", fontSize: 15 },
});
