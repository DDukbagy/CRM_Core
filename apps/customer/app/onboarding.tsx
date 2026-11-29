// 처음 들어온 고객의 두 단계: ① 약관·개인정보 처리 동의 ② 강사가 등록한 내 정보 확인 (틀린 곳은 여기서 바로 고친다)
// 고친 내용은 회원 정보 자체에 저장되므로 담당 강사와 관리자 화면에도 그대로 보인다
// 두 단계를 모두 마쳐야 동의가 저장되고 앱 화면으로 넘어간다. 문서가 바뀌면(버전이 오르면) 다시 이 화면이 뜬다
import { useEffect, useState } from "react";
import { ActivityIndicator, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { ApiError, apiFetch } from "@/lib/api";
import { supabase } from "@/lib/supabase";
import { markConsentDone } from "@/lib/consent";
import type { ConsentStatus, UserRead } from "@/types/api";

const GENDERS = [["MALE", "남성"], ["FEMALE", "여성"], ["OTHER", "기타"]] as const;

// 생년월일이 실제 있는 날짜인지 (YYYY-MM-DD)
function validDate(v: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
  if (!m) return false;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return d.getFullYear() === Number(m[1]) && d.getMonth() === Number(m[2]) - 1 && d.getDate() === Number(m[3]) && d <= new Date();
}

export default function OnboardingScreen() {
  const router = useRouter();
  const [step, setStep] = useState<"consent" | "confirm">("consent");
  const [status, setStatus] = useState<ConsentStatus | null>(null);
  const [me, setMe] = useState<UserRead | null>(null);
  const [checked, setChecked] = useState<Record<string, boolean>>({});
  const [form, setForm] = useState({ name: "", phone: "", birth: "", gender: "", purpose: "" });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let alive = true;
    setError(null);
    Promise.all([apiFetch<ConsentStatus>("/consents/me"), apiFetch<UserRead>("/users/me")])
      .then(([c, u]) => {
        if (!alive) return;
        setStatus(c); setMe(u);
        setForm({ name: u.display_name ?? "", phone: u.phone ?? "", birth: u.birth_date ?? "", gender: u.gender ?? "", purpose: u.lesson_purpose ?? "" });
        setChecked(Object.fromEntries(c.documents.map(d => [d.key, d.agreed])));
      })
      .catch(() => { if (alive) setError("정보를 불러오지 못했습니다"); });
    return () => { alive = false; };
  }, [attempt]);

  const documents = status?.documents ?? [];
  const allChecked = documents.length > 0 && documents.every(d => checked[d.key]);

  async function finish() {
    if (!status || !me) return;
    const name = form.name.trim(), birth = form.birth.trim();
    if (!name) { setError("이름을 입력해 주세요"); return; }
    if (birth && !validDate(birth)) { setError("생년월일은 1990-03-15 처럼 입력해 주세요"); return; }
    setSaving(true); setError(null);
    try {
      // 고친 곳이 있으면 회원 정보부터 저장한다 (강사·관리자 화면에도 이 값이 보인다)
      const next = { display_name: name, phone: form.phone.trim() || null, birth_date: birth || null, gender: form.gender || null, lesson_purpose: form.purpose.trim() || null };
      const before = { display_name: me.display_name, phone: me.phone ?? null, birth_date: me.birth_date ?? null, gender: me.gender ?? null, lesson_purpose: me.lesson_purpose ?? null };
      if (JSON.stringify(next) !== JSON.stringify(before)) {
        setMe(await apiFetch<UserRead>("/users/me", { method: "PATCH", body: next }));
      }
      await apiFetch<ConsentStatus>("/consents/me", {
        method: "POST",
        body: { documents: Object.fromEntries(documents.map(d => [d.key, d.version])) },
      });
      markConsentDone();
      router.replace("/(tabs)");
    } catch (e) {
      // 그사이 문서가 바뀌었으면(409) 새 문서를 다시 보여 준다
      if (e instanceof ApiError && e.status === 409) { setStep("consent"); setAttempt(n => n + 1); }
      setError(e instanceof ApiError ? e.message : "저장하지 못했습니다. 다시 시도해 주세요");
    } finally { setSaving(false); }
  }

  if (!status || !me) {
    return (
      <View style={s.center}>
        {error ? (
          <>
            <Text style={s.error}>{error}</Text>
            <Pressable style={s.ghostBtn} onPress={() => setAttempt(n => n + 1)}><Text style={s.ghostText}>다시 시도</Text></Pressable>
            <Pressable onPress={() => supabase.auth.signOut()} hitSlop={8}><Text style={s.quiet}>다른 이메일로 들어가기</Text></Pressable>
          </>
        ) : <ActivityIndicator />}
      </View>
    );
  }

  const set = (patch: Partial<typeof form>) => { setForm(f => ({ ...f, ...patch })); setError(null); };

  return (
    <KeyboardAvoidingView style={s.screen} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <ScrollView contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">
        <Text style={s.stepText}>{step === "consent" ? "1 / 2" : "2 / 2"}</Text>
        {step === "consent" ? (
          <>
            <Text style={s.title}>약관과 개인정보 처리에 동의해 주세요</Text>
            <Text style={s.lead}>아래 두 문서에 모두 동의해야 서비스를 이용할 수 있습니다</Text>
            <View style={s.card}>
              {documents.map((d, i) => (
                <View key={d.key} style={[s.docRow, i > 0 && s.rowLine]}>
                  <Pressable
                    style={s.docCheck} hitSlop={8}
                    onPress={() => setChecked(c => ({ ...c, [d.key]: !c[d.key] }))}
                    accessibilityRole="checkbox" accessibilityState={{ checked: !!checked[d.key] }} accessibilityLabel={`${d.title} 동의`}
                  >
                    <View style={[s.box, checked[d.key] && s.boxOn]}>
                      {checked[d.key] && <Ionicons name="checkmark" size={16} color="#fff" />}
                    </View>
                    <Text style={s.docTitle}>{d.title} <Text style={s.required}>(필수)</Text></Text>
                  </Pressable>
                  <Pressable onPress={() => router.push(`/legal/${d.key}` as any)} hitSlop={8}>
                    <Text style={s.docLink}>보기</Text>
                  </Pressable>
                </View>
              ))}
            </View>
            <Pressable onPress={() => setChecked(Object.fromEntries(documents.map(d => [d.key, !allChecked])))} hitSlop={8}>
              <Text style={s.allLink}>{allChecked ? "모두 해제" : "모두 동의"}</Text>
            </Pressable>
          </>
        ) : (
          <>
            <Text style={s.title}>등록된 내 정보를 확인해 주세요</Text>
            <Text style={s.lead}>담당 강사가 등록한 정보입니다. 틀린 곳은 바로 고쳐 주세요. 고친 내용은 담당 강사에게도 보입니다</Text>
            <View style={s.form}>
              <Text style={s.label}>이름</Text>
              <TextInput style={s.input} value={form.name} onChangeText={t => set({ name: t })} maxLength={40} editable={!saving} />

              <Text style={s.label}>이메일</Text>
              <View style={[s.input, s.inputLocked]}><Text style={s.lockedText}>{me.email}</Text></View>
              <Text style={s.hint}>로그인에 쓰는 주소라 여기서는 바꿀 수 없습니다. 바꿔야 하면 담당 강사에게 알려 주세요</Text>

              <Text style={s.label}>전화번호</Text>
              <TextInput style={s.input} value={form.phone} onChangeText={t => set({ phone: t })} placeholder="010-0000-0000" keyboardType="phone-pad" maxLength={20} editable={!saving} />

              <Text style={s.label}>생년월일</Text>
              <TextInput style={s.input} value={form.birth} onChangeText={t => set({ birth: t })} placeholder="1990-03-15" keyboardType="numbers-and-punctuation" maxLength={10} editable={!saving} />

              <Text style={s.label}>성별</Text>
              <View style={s.chips}>
                {GENDERS.map(([value, label]) => (
                  <Pressable key={value} style={[s.chip, form.gender === value && s.chipOn]} onPress={() => set({ gender: form.gender === value ? "" : value })} disabled={saving}>
                    <Text style={[s.chipText, form.gender === value && s.chipTextOn]}>{label}</Text>
                  </Pressable>
                ))}
              </View>

              <Text style={s.label}>레슨 목적</Text>
              <TextInput style={s.input} value={form.purpose} onChangeText={t => set({ purpose: t })} placeholder="예: 스윙 교정" maxLength={500} editable={!saving} />
            </View>
          </>
        )}
        {error && <Text style={s.error}>{error}</Text>}
      </ScrollView>

      <View style={s.footer}>
        {step === "confirm" && (
          <Pressable style={s.ghostBtn} onPress={() => { setStep("consent"); setError(null); }} disabled={saving}>
            <Text style={s.ghostText}>이전</Text>
          </Pressable>
        )}
        <Pressable
          style={[s.btn, ((step === "consent" && !allChecked) || saving) && s.btnOff]}
          disabled={(step === "consent" && !allChecked) || saving}
          onPress={() => (step === "consent" ? setStep("confirm") : finish())}
        >
          {saving ? <ActivityIndicator color="#fff" /> : <Text style={s.btnText}>{step === "consent" ? "다음" : "확인하고 시작"}</Text>}
        </Pressable>
      </View>
    </KeyboardAvoidingView>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: "#eef2ec" },
  center: { flex: 1, alignItems: "center", justifyContent: "center", gap: 16, padding: 24, backgroundColor: "#eef2ec" },
  content: { padding: 24, paddingTop: 64, gap: 12 },
  stepText: { fontSize: 13, fontFamily: "NotoSansKR_400Regular", color: "#55605a", fontVariant: ["tabular-nums"] },
  title: { fontSize: 22, lineHeight: 30, fontFamily: "NotoSansKR_500Medium", color: "#111715" },
  lead: { fontSize: 14, fontFamily: "NotoSansKR_400Regular", lineHeight: 21, color: "#55605a", marginBottom: 8 },
  card: { backgroundColor: "#fff", borderRadius: 12, borderWidth: 1, borderColor: "#dde2de", paddingHorizontal: 16 },
  rowLine: { borderTopWidth: 1, borderTopColor: "#f4f6f4" },
  docRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", height: 56, gap: 12 },
  docCheck: { flexDirection: "row", alignItems: "center", gap: 12, flex: 1 },
  box: { width: 24, height: 24, borderRadius: 6, borderWidth: 1, borderColor: "#cdd3cf", alignItems: "center", justifyContent: "center", backgroundColor: "#fff" },
  boxOn: { backgroundColor: "#111715", borderColor: "#111715" },
  docTitle: { fontSize: 15, fontFamily: "NotoSansKR_400Regular", color: "#111715" },
  required: { fontSize: 13, fontFamily: "NotoSansKR_400Regular", color: "#55605a" },
  docLink: { fontSize: 14, fontFamily: "NotoSansKR_400Regular", color: "#111715" },
  allLink: { fontSize: 14, fontFamily: "NotoSansKR_400Regular", color: "#111715", alignSelf: "flex-end" },
  form: { gap: 8 },
  label: { fontSize: 13, fontFamily: "NotoSansKR_400Regular", color: "#55605a", marginTop: 8 },
  input: { borderWidth: 1, borderColor: "#cdd3cf", borderRadius: 10, paddingHorizontal: 16, height: 48, fontSize: 15, fontFamily: "NotoSansKR_400Regular", color: "#111715", backgroundColor: "#fff" },
  inputLocked: { backgroundColor: "#f4f6f4", borderColor: "#dde2de", justifyContent: "center" },
  lockedText: { fontSize: 15, fontFamily: "NotoSansKR_400Regular", color: "#55605a" },
  hint: { fontSize: 12, fontFamily: "NotoSansKR_400Regular", lineHeight: 18, color: "#55605a" },
  chips: { flexDirection: "row", gap: 8 },
  chip: { paddingHorizontal: 16, height: 40, borderRadius: 8, borderWidth: 1, borderColor: "#cdd3cf", alignItems: "center", justifyContent: "center", backgroundColor: "#fff" },
  chipOn: { backgroundColor: "#111715", borderColor: "#111715" },
  chipText: { fontSize: 14, fontFamily: "NotoSansKR_400Regular", color: "#55605a" },
  chipTextOn: { color: "#fff" },
  error: { fontSize: 14, fontFamily: "NotoSansKR_400Regular", color: "#a32116", lineHeight: 20 },
  quiet: { fontSize: 14, fontFamily: "NotoSansKR_400Regular", color: "#55605a" },
  footer: { flexDirection: "row", gap: 12, padding: 24, paddingBottom: 32 },
  btn: { flex: 1, height: 48, borderRadius: 10, backgroundColor: "#111715", alignItems: "center", justifyContent: "center" },
  btnOff: { opacity: 0.4 },
  btnText: { color: "#fff", fontSize: 16, fontFamily: "NotoSansKR_500Medium" },
  ghostBtn: { height: 48, paddingHorizontal: 20, borderRadius: 10, borderWidth: 1, borderColor: "#cdd3cf", alignItems: "center", justifyContent: "center", backgroundColor: "#fff" },
  ghostText: { fontSize: 15, fontFamily: "NotoSansKR_400Regular", color: "#55605a" },
});
