// 구글 캘린더 연결: 연결하면 확정된 레슨이 내 구글 캘린더에 올라가고, 취소되면 지워진다
// 구글 동의 화면으로 갔다가 이 화면으로 돌아오는 방식이라 지금은 웹에서만 보인다
import { useCallback, useEffect, useState } from "react";
import { Platform, Pressable, StyleSheet, Text, View } from "react-native";
import { appAlert } from "@/lib/alert";
import { apiFetch } from "@/lib/api";
import type { GoogleCalendarStatus } from "@/types/api";

const RESULT_TEXT: Record<string, string> = {
  connected: "구글 캘린더를 연결했습니다. 확정된 레슨이 캘린더에 올라갑니다.",
  cancelled: "구글 캘린더 연결을 취소했습니다.",
  failed: "구글 캘린더를 연결하지 못했습니다. 다시 시도해 주세요.",
};

export default function GoogleCalendarRow() {
  const [status, setStatus] = useState<GoogleCalendarStatus | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    apiFetch<GoogleCalendarStatus>("/google-calendar").then(setStatus).catch(() => setStatus(null));
  }, []);

  useEffect(() => {
    if (Platform.OS !== "web") return;
    load();
    // 구글에서 돌아왔으면 결과를 한 번 알리고 주소에서 지운다 (새로고침해도 다시 뜨지 않게)
    const url = new URL(window.location.href);
    const result = url.searchParams.get("google_calendar");
    if (result) {
      url.searchParams.delete("google_calendar");
      window.history.replaceState(null, "", url.toString());
      appAlert("구글 캘린더", RESULT_TEXT[result] ?? RESULT_TEXT.failed, [{ text: "확인" }]);
    }
  }, [load]);

  if (Platform.OS !== "web" || !status?.available) return null;

  async function connect() {
    setBusy(true);
    try {
      const { url } = await apiFetch<{ url: string }>("/google-calendar/connect", {
        method: "POST",
        body: { return_to: `${window.location.origin}${window.location.pathname}` },
      });
      window.location.href = url;
    } catch (e) {
      appAlert("구글 캘린더", e instanceof Error ? e.message : "연결을 시작하지 못했습니다.", [{ text: "확인" }]);
      setBusy(false);
    }
  }

  function disconnect() {
    appAlert("구글 캘린더", "연결을 해제할까요? 이미 올라간 일정은 그대로 남습니다.", [
      { text: "취소", style: "cancel" },
      {
        text: "해제",
        style: "destructive",
        onPress: async () => {
          setBusy(true);
          try { await apiFetch("/google-calendar", { method: "DELETE" }); } catch { /* 아래에서 상태를 다시 읽는다 */ }
          setBusy(false);
          load();
        },
      },
    ]);
  }

  return (
    <View style={s.row}>
      <View style={{ flex: 1 }}>
        <Text style={s.title}>구글 캘린더</Text>
        <Text style={s.desc}>{status.connected ? "확정된 레슨이 캘린더에 올라갑니다" : "연결하면 확정된 레슨이 캘린더에 올라갑니다"}</Text>
      </View>
      <Pressable style={[s.btn, status.connected && s.btnOff]} disabled={busy} onPress={status.connected ? disconnect : connect}>
        <Text style={[s.btnTxt, status.connected && s.btnTxtOff]}>{status.connected ? "해제" : "연결"}</Text>
      </Pressable>
    </View>
  );
}

const s = StyleSheet.create({
  row: {
    flexDirection: "row", alignItems: "center", gap: 12, alignSelf: "stretch",
    backgroundColor: "#fff", borderRadius: 12, padding: 16, marginHorizontal: 16, marginBottom: 12,
  },
  title: { fontSize: 15, fontFamily: "NotoSansKR_700Bold", color: "#111715" },
  desc: { fontSize: 12, fontFamily: "NotoSansKR_400Regular", color: "#6b7872", marginTop: 2 },
  btn: { backgroundColor: "#111715", borderRadius: 10, paddingVertical: 10, paddingHorizontal: 16 },
  btnOff: { backgroundColor: "#fff", borderWidth: 1, borderColor: "#c9d1cc" },
  btnTxt: { color: "#fff", fontSize: 14, fontFamily: "NotoSansKR_700Bold" },
  btnTxtOff: { color: "#55605a" },
});
