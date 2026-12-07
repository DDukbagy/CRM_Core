// 첫 화면: 이메일 인증으로 들어온다 (비밀번호 없음)
// 강사는 직접 가입하지 않는다. 관리자가 등록해 둔 이메일로 인증 코드를 받아 입력하면 로그인된다
import { useEffect, useState } from "react";
import { ActivityIndicator, KeyboardAvoidingView, Platform, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { router } from "expo-router";
import { supabase } from "@/lib/supabase";
import { ApiError, apiFetch } from "@/lib/api";
import { findQuickLogin, type QuickLogin } from "@/lib/quickLogin";
import type { UserRead } from "@/types/api";

// 화면이 바뀐 뒤에도 메시지를 보여 주기 위한 모듈 변수 (로그아웃되면 이 화면이 다시 그려진다)
let pendingError: string | null = null;

const NETWORK_ERROR = "서버에 연결할 수 없습니다. 잠시 후 다시 시도해 주세요";

export default function LoginScreen() {
  const [step, setStep] = useState<"email" | "code">("email");
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (pendingError) { setErrorMsg(pendingError); pendingError = null; }
  }, []);

  async function sendCode() {
    // 개발·데모: 이메일 칸에 빠른 로그인 코드를 넣었으면 인증 메일 없이 그 계정으로 들어간다
    const quick = findQuickLogin(email);
    if (quick) { await verify(quick); return; }
    const address = email.trim().toLowerCase();
    if (!/^[A-Za-z0-9_%+-]+(\.[A-Za-z0-9_%+-]+)*@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$/.test(address)) { setErrorMsg("이메일 주소를 확인해 주세요"); return; }
    setLoading(true); setErrorMsg(null);
    try {
      const { error } = await supabase.auth.signInWithOtp({ email: address, options: { shouldCreateUser: true } });
      if (error) throw error;
      setEmail(address); setCode(""); setStep("code");
    } catch (e: any) {
      const msg = String(e?.message ?? "");
      const reason =
        /rate limit|security purposes/i.test(msg) ? "잠시 후 다시 요청해 주세요"
        : /fetch|network/i.test(msg) ? NETWORK_ERROR
        : /signups? not allowed|signup is disabled/i.test(msg) ? "인증 메일을 보낼 수 없는 설정입니다 (새 사용자 가입이 꺼져 있음)"
        : /error sending/i.test(msg) ? "인증 메일을 보내지 못했습니다 (메일 발송 설정을 확인해 주세요)"
        : /invalid/i.test(msg) ? "이메일 주소를 확인해 주세요"
        : "인증 코드를 보내지 못했습니다";
      // 개발 중에는 인증 서버가 준 원래 이유도 함께 보여 준다 (설정 문제를 찾기 위해)
      setErrorMsg(__DEV__ && msg ? `${reason}\n(${msg})` : reason);
    } finally { setLoading(false); }
  }

  // 인증 코드 확인 또는 빠른 로그인(개발·데모) → 그 뒤의 확인은 같다
  async function verify(quick?: QuickLogin) {
    const token = code.replace(/\D/g, "");
    if (!quick && token.length < 6) { setErrorMsg("메일로 받은 인증 코드를 입력해 주세요"); return; }
    setLoading(true); setErrorMsg(null);
    let signedIn = false;
    try {
      const { error } = quick
        ? await supabase.auth.signInWithPassword({ email: quick.email, password: quick.password })
        : await supabase.auth.verifyOtp({ email, token, type: "email" });
      if (error) throw error;
      signedIn = true;

      // 등록된 강사인지 서버가 확인한다. 등록되지 않은 이메일이면 403 → 로그아웃하고 이유를 보여 준다
      const me = await apiFetch<UserRead>("/users/me");
      if (me.role !== "INSTRUCTOR" && me.role !== "ADMIN") {
        pendingError = "강사용 앱입니다. 고객은 고객용 앱을 이용해 주세요";
        await supabase.auth.signOut();
        return;
      }
      router.replace("/(tabs)");
    } catch (e: any) {
      if (signedIn) {
        pendingError = e instanceof ApiError && e.status === 403 ? e.message : /fetch|network/i.test(String(e?.message ?? "")) ? NETWORK_ERROR : (e?.message ?? "로그인하지 못했습니다");
        await supabase.auth.signOut();
        // 로그아웃되면 이 화면이 새로 그려질 수 있다. 그 경우에도 이유가 보이도록 pendingError 는 남겨 둔다
        setStep("email"); setErrorMsg(pendingError);
      } else {
        setErrorMsg(quick ? "이 코드로 들어가지 못했습니다 (계정이나 비밀번호 설정을 확인해 주세요)" : "인증 코드가 맞지 않거나 시간이 지났습니다");
      }
    } finally { setLoading(false); }
  }

  return (
    <KeyboardAvoidingView style={s.screen} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <View style={s.body}>
        <Text style={s.title}>골프 CRM</Text>
        {step === "email" ? (
          <>
            <Text style={s.lead}>관리자가 등록한 강사 이메일을 입력하세요</Text>
            <TextInput
              value={email} onChangeText={t => { setEmail(t); setErrorMsg(null); pendingError = null; }}
              placeholder="이메일" autoCapitalize="none" autoCorrect={false} keyboardType="email-address"
              autoComplete="email" editable={!loading} style={s.input} onSubmitEditing={sendCode} returnKeyType="send"
            />
          </>
        ) : (
          <>
            <Text style={s.lead}>{email} 로 보낸 인증 코드를 입력하세요</Text>
            <TextInput
              value={code} onChangeText={t => { setCode(t); setErrorMsg(null); }}
              placeholder="인증 코드" keyboardType="number-pad" autoComplete="one-time-code" maxLength={10}
              editable={!loading} style={[s.input, s.codeInput]} onSubmitEditing={() => verify()} returnKeyType="done" autoFocus
            />
          </>
        )}

        {errorMsg && <Text style={s.error}>{errorMsg}</Text>}

        <Pressable onPress={step === "email" ? sendCode : () => verify()} disabled={loading} style={[s.btn, loading && s.btnBusy]}>
          {loading ? <ActivityIndicator color="#fff" /> : <Text style={s.btnText}>{step === "email" ? "인증 코드 받기" : "확인"}</Text>}
        </Pressable>

        {step === "code" && (
          <View style={s.subRow}>
            <Pressable onPress={sendCode} disabled={loading} hitSlop={8}><Text style={s.subLink}>코드 다시 받기</Text></Pressable>
            <Text style={s.dot}>·</Text>
            <Pressable onPress={() => { setStep("email"); setErrorMsg(null); }} disabled={loading} hitSlop={8}><Text style={s.subLink}>이메일 바꾸기</Text></Pressable>
          </View>
        )}
      </View>

      <View style={s.legalRow}>
        <Pressable onPress={() => router.push("/legal/terms" as any)} hitSlop={8}><Text style={s.legalText}>이용약관</Text></Pressable>
        <Text style={s.dot}>·</Text>
        <Pressable onPress={() => router.push("/legal/privacy" as any)} hitSlop={8}><Text style={s.legalText}>개인정보처리방침</Text></Pressable>
      </View>
    </KeyboardAvoidingView>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: "#fff", padding: 24 },
  body: { flex: 1, justifyContent: "center", gap: 16 },
  title: { fontSize: 24, fontFamily: "NotoSansKR_500Medium", color: "#111715" },
  lead: { fontSize: 15, fontFamily: "NotoSansKR_400Regular", lineHeight: 22, color: "#55605a", marginBottom: 4 },
  input: { borderWidth: 1, borderColor: "#cdd3cf", borderRadius: 10, paddingHorizontal: 16, paddingVertical: 12, fontSize: 16, fontFamily: "NotoSansKR_400Regular", color: "#111715" },
  codeInput: { fontSize: 22, fontFamily: "NotoSansKR_400Regular", letterSpacing: 4, fontVariant: ["tabular-nums"] },
  error: { color: "#a32116", fontSize: 14, fontFamily: "NotoSansKR_400Regular", lineHeight: 20 },
  btn: { backgroundColor: "#111715", height: 48, borderRadius: 10, alignItems: "center", justifyContent: "center" },
  btnBusy: { opacity: 0.6 },
  btnText: { color: "#fff", fontSize: 16, fontFamily: "NotoSansKR_500Medium" },
  subRow: { flexDirection: "row", justifyContent: "center", alignItems: "center", gap: 8 },
  subLink: { color: "#111715", fontSize: 14, fontFamily: "NotoSansKR_400Regular" },
  legalRow: { flexDirection: "row", justifyContent: "center", alignItems: "center", gap: 8, paddingBottom: 8 },
  legalText: { color: "#55605a", fontSize: 13, fontFamily: "NotoSansKR_400Regular" },
  dot: { color: "#cdd3cf", fontSize: 13, fontFamily: "NotoSansKR_400Regular" },
});
