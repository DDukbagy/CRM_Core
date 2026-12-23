// 내 정보 탭: 프로필, 정보 수정, 로그아웃, 회원 탈퇴
import { useEffect, useRef, useState, useCallback } from "react";
import { View, Text, Pressable, ActivityIndicator, StyleSheet, Platform, ScrollView } from "react-native";
import { appAlert } from "@/lib/alert";
import { useRouter, useFocusEffect } from "expo-router";
import { apiFetch } from "@/lib/api";
import { supabase } from "@/lib/supabase";
import { unregisterPushToken } from "@/lib/push";
import type { UserRead } from "@/types/api";
import GoogleCalendarRow from "@/components/GoogleCalendarRow";

const roleLabel: Record<string, string> = {
  CUSTOMER: "고객",
  INSTRUCTOR: "강사",
  CONTENT_MANAGER: "콘텐츠 매니저",
  ADMIN: "관리자",
};

export default function ProfileScreen() {
  const router = useRouter();
  const [user, setUser] = useState<UserRead | null>(null);
  const [loading, setLoading] = useState(true);
  const initialLoaded = useRef(false);

  // 프로필 수정 후 돌아왔을 때 자동 갱신
  useFocusEffect(
    useCallback(() => {
      if (!initialLoaded.current) setLoading(true);
      apiFetch<UserRead>("/users/me")
        .then(setUser)
        .catch(() => {})
        .finally(() => { setLoading(false); initialLoaded.current = true; });
    }, [])
  );

  async function handleLogout() {
    const doLogout = async () => {
      await unregisterPushToken();
      await supabase.auth.signOut();
    };
    if (Platform.OS === "web") {
      if (!window.confirm("로그아웃하면 다시 들어올 때 이메일 인증이 필요합니다. 로그아웃할까요?")) return;
      await doLogout();
    } else {
      appAlert("로그아웃", "로그아웃하면 다시 들어올 때 이메일 인증이 필요합니다. 로그아웃할까요?", [
        { text: "취소", style: "cancel" },
        { text: "로그아웃", style: "destructive", onPress: doLogout },
      ]);
    }
  }

  // 회원 탈퇴: 개인정보는 지우고 결제·계약 기록은 법정 보존 기간(5년) 동안 남는다 (백엔드 POST /users/me/withdraw)
  async function handleWithdraw() {
    const title = "회원 탈퇴";
    const message =
      "탈퇴하면 이름·연락처 등 계정 정보가 삭제되고 다시 로그인할 수 없습니다.\n" +
      "결제·멤버십·수강권 기록은 관련 법(전자상거래법)에 따라 5년간 보관됩니다.";
    const doWithdraw = async () => {
      try {
        await apiFetch("/users/me/withdraw", { method: "POST" });
      } catch (e) {
        const msg = e instanceof Error ? e.message : "탈퇴 처리에 실패했습니다.";
        if (Platform.OS === "web") window.alert(msg); else appAlert("오류", msg);
        return;
      }
      await supabase.auth.signOut();
    };
    if (Platform.OS === "web") {
      if (!window.confirm(`${title}\n\n${message}`)) return;
      await doWithdraw();
    } else {
      appAlert(title, message, [
        { text: "취소", style: "cancel" },
        { text: "탈퇴", style: "destructive", onPress: doWithdraw },
      ]);
    }
  }

  if (loading) {
    return <View style={s.center}><ActivityIndicator size="large" /></View>;
  }

  return (
    // 스크롤: 작은 화면에서도 아래쪽 버튼(로그아웃·회원 탈퇴)이 하단 탭·가운데 홈 버튼에 가리지 않게
    <ScrollView style={s.container} contentContainerStyle={{ paddingBottom: 48 }}>
      {/* 프로필 헤더 */}
      <View style={s.header}>
        <View style={s.avatar}>
          <Text style={s.avatarText}>{user?.display_name?.[0] ?? "?"}</Text>
        </View>
        <Text style={s.name}>{user?.display_name}</Text>
        <Text style={s.role}>{roleLabel[user?.role ?? ""] ?? user?.role}</Text>
      </View>

      {/* 기본 정보 카드 */}
      <View style={s.infoCard}>
        <InfoRow label="이메일" value={user?.email ?? "-"} />
        <InfoRow label="사용자명" value={user?.username ?? "-"} />
        <InfoRow label="전화번호" value={user?.phone ?? "미등록"} />
        <InfoRow label="가입일" value={user?.created_at ? user.created_at.slice(0, 10) : "-"} />
      </View>

      {/* 레슨 정보 카드 */}
      {(user?.birth_date || user?.gender || user?.lesson_purpose) && (
        <View style={s.infoCard}>
          {user?.birth_date && <InfoRow label="생년월일" value={user.birth_date} />}
          {user?.gender && (
            <InfoRow
              label="성별"
              value={user.gender === "MALE" ? "남성" : user.gender === "FEMALE" ? "여성" : "기타"}
            />
          )}
          {user?.lesson_purpose && <InfoRow label="레슨 목적" value={user.lesson_purpose} />}
        </View>
      )}

      {/* 프로필 수정 */}
      <Pressable style={s.editBtn} onPress={() => router.push({ pathname: "/edit-profile" as any, params: { user: JSON.stringify(user) } })}>
        <Text style={s.editBtnText}>프로필 수정</Text>
      </Pressable>

      <GoogleCalendarRow />

      {/* 로그아웃 */}
      <Pressable style={s.logoutBtn} onPress={handleLogout}>
        <Text style={s.logoutText}>로그아웃</Text>
      </Pressable>

      {/* 약관·개인정보처리방침 */}
      <View style={s.legalRow}>
        <Pressable onPress={() => router.push("/legal/terms" as any)} hitSlop={8}>
          <Text style={s.legalText}>이용약관</Text>
        </Pressable>
        <Text style={s.legalDot}>·</Text>
        <Pressable onPress={() => router.push("/legal/privacy" as any)} hitSlop={8}>
          <Text style={s.legalText}>개인정보처리방침</Text>
        </Pressable>
      </View>

      {/* 회원 탈퇴 */}
      <Pressable style={s.withdrawBtn} onPress={handleWithdraw}>
        <Text style={s.withdrawText}>회원 탈퇴</Text>
      </Pressable>
    </ScrollView>
  );
}

function InfoRow({ label, value }: { label: string; value: string }) {
  return (
    <View style={s.row}>
      <Text style={s.rowLabel}>{label}</Text>
      <Text style={s.rowValue}>{value}</Text>
    </View>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: "#eef2ec" },
  center: { flex: 1, alignItems: "center", justifyContent: "center" },
  header: { alignItems: "center", padding: 32, backgroundColor: "#fff", borderBottomWidth: 1, borderBottomColor: "#f4f6f4" },
  avatar: { width: 72, height: 72, borderRadius: 36, backgroundColor: "#111715", alignItems: "center", justifyContent: "center", marginBottom: 12 },
  avatarText: { color: "#fff", fontSize: 28, fontFamily: "NotoSansKR_700Bold" },
  name: { fontSize: 20, fontFamily: "NotoSansKR_700Bold", color: "#111715" },
  role: { fontSize: 13, fontFamily: "NotoSansKR_400Regular", color: "#55605a", marginTop: 4 },
  infoCard: { margin: 16, backgroundColor: "#fff", borderRadius: 12, overflow: "hidden", elevation: 2 },
  row: { flexDirection: "row", justifyContent: "space-between", paddingHorizontal: 16, paddingVertical: 16, borderBottomWidth: 1, borderBottomColor: "#f4f6f4" },
  rowLabel: { fontSize: 14, fontFamily: "NotoSansKR_400Regular", color: "#55605a" },
  rowValue: { fontSize: 14, color: "#111715", fontFamily: "NotoSansKR_500Medium", maxWidth: "60%", textAlign: "right" },
  menuBtn: { marginHorizontal: 16, marginTop: 8, padding: 16, backgroundColor: "#fff", borderRadius: 12, flexDirection: "row", justifyContent: "space-between", alignItems: "center", borderWidth: 1, borderColor: "#dde2de" },
  menuBtnText: { color: "#55605a", fontFamily: "NotoSansKR_500Medium", fontSize: 15 },
  menuArrow: { color: "#6b7872", fontSize: 20, fontFamily: "NotoSansKR_400Regular", lineHeight: 22 },
  editBtn: { marginHorizontal: 16, marginTop: 8, padding: 16, backgroundColor: "#f4f6f4", borderRadius: 12 },
  editBtnText: { textAlign: "center", color: "#55605a", fontFamily: "NotoSansKR_500Medium", fontSize: 15 },
  logoutBtn: { marginHorizontal: 16, marginTop: 8, padding: 16, backgroundColor: "#fde8e6", borderRadius: 12 },
  logoutText: { textAlign: "center", color: "#a32116", fontFamily: "NotoSansKR_700Bold", fontSize: 15 },
  legalRow: { flexDirection: "row", justifyContent: "center", alignItems: "center", gap: 8, marginTop: 12 },
  legalText: { color: "#55605a", fontSize: 13, fontFamily: "NotoSansKR_400Regular" },
  legalDot: { color: "#cdd3cf", fontSize: 13, fontFamily: "NotoSansKR_400Regular" },
  withdrawBtn: { marginHorizontal: 16, marginTop: 4, marginBottom: 24, padding: 10, alignItems: "center" },
  withdrawText: { color: "#6b7872", fontSize: 13, fontFamily: "NotoSansKR_400Regular", textDecorationLine: "underline" },
});
