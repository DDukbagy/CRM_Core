// 고객 탭: 담당 고객 목록·검색, 고객 등록 (고객은 직접 가입하지 않는다. 등록해 둔 이메일로 앱에서 인증해 처음 들어온다)
import { useEffect, useState, useCallback } from "react";
import { View, Text, ScrollView, Pressable, TextInput, RefreshControl, StyleSheet, Modal, ActivityIndicator } from "react-native";
import { appAlert } from "@/lib/alert";
import { router } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { apiFetch } from "@/lib/api";
import { useCustomerRegister } from "@/lib/customerRegisterContext";
import type { CustomerRegistrationRead, UsersListResponse, UserRead } from "@/types/api";

const GENDERS = [["MALE", "남성"], ["FEMALE", "여성"], ["OTHER", "기타"]] as const;
const EMPTY_FORM = { name: "", email: "", phone: "", birth: "", gender: "", purpose: "", guardian: false };

// 만 나이 (생년월일이 YYYY-MM-DD 가 아니면 null)
function ageOf(birth: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(birth);
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const date = new Date(y, mo - 1, d);
  if (date.getFullYear() !== y || date.getMonth() !== mo - 1 || date.getDate() !== d) return null;
  const now = new Date();
  return now.getFullYear() - y - (now.getMonth() + 1 < mo || (now.getMonth() + 1 === mo && now.getDate() < d) ? 1 : 0);
}

export default function CustomersScreen() {
  const [customers, setCustomers] = useState<UserRead[]>([]);
  const [search, setSearch] = useState("");
  const [refreshing, setRefreshing] = useState(false);

  // 고객 등록 모달
  const { isOpen, close } = useCustomerRegister();
  const [form, setForm] = useState(EMPTY_FORM);
  const [pending, setPending] = useState<CustomerRegistrationRead[]>([]);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");

  const load = useCallback(async () => {
    try {
      const res = await apiFetch<UsersListResponse>("/users?limit=100");
      setCustomers(res.items.filter(u => u.role === "CUSTOMER"));
    } catch { /* ignore */ }
    try {
      setPending(await apiFetch<CustomerRegistrationRead[]>("/users/me/customer-registrations"));
    } catch { /* ignore */ }
  }, []);

  useEffect(() => { load(); }, [load]);
  const onRefresh = async () => { setRefreshing(true); await load(); setRefreshing(false); };

  const filtered = customers.filter(c =>
    c.display_name.includes(search) ||
    (c.phone ?? "").includes(search) ||
    (c.email ?? "").includes(search)
  );

  const set = (patch: Partial<typeof EMPTY_FORM>) => { setForm(f => ({ ...f, ...patch })); setErrorMsg(""); };
  const handleClose = () => { setForm(EMPTY_FORM); setErrorMsg(""); close(); };

  const age = ageOf(form.birth.trim());
  const needsGuardian = age !== null && age < 14;

  const handleRegister = async () => {
    const email = form.email.trim().toLowerCase();
    const birth = form.birth.trim();
    if (!form.name.trim()) { setErrorMsg("이름을 입력해 주세요"); return; }
    if (!/^[A-Za-z0-9_%+-]+(\.[A-Za-z0-9_%+-]+)*@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$/.test(email)) { setErrorMsg("이메일 주소를 확인해 주세요"); return; }
    if (birth && age === null) { setErrorMsg("생년월일은 2010-03-15 처럼 입력해 주세요"); return; }
    if (needsGuardian && !form.guardian) { setErrorMsg("만 14세 미만 고객은 법정대리인의 동의를 받아야 등록할 수 있습니다"); return; }
    if (customers.some(c => c.email?.toLowerCase() === email)) { setErrorMsg("이미 담당 고객으로 등록되어 있습니다"); return; }

    setLoading(true);
    setErrorMsg("");
    try {
      const result = await apiFetch<CustomerRegistrationRead>("/users/me/customer-registrations", {
        method: "POST",
        body: {
          email, display_name: form.name.trim(),
          phone: form.phone.trim() || null, birth_date: birth || null, gender: form.gender || null,
          lesson_purpose: form.purpose.trim() || null, guardian_consent: needsGuardian && form.guardian,
        },
      });
      await load();
      handleClose();
      appAlert("등록 완료", result.status === "LINKED"
        ? `${result.display_name}님을 담당 고객으로 연결했습니다.`
        : `${result.display_name}님을 등록했습니다. 고객이 앱에서 ${result.email} 로 인증하면 담당 고객 목록에 나타납니다.`);
    } catch (e: any) {
      setErrorMsg(e?.message ?? "등록하지 못했습니다");
    } finally {
      setLoading(false);
    }
  };

  const cancelPending = (r: CustomerRegistrationRead) => {
    appAlert("등록 취소", `${r.display_name}님(${r.email})의 등록을 취소할까요?`, [
      { text: "닫기", style: "cancel" },
      { text: "등록 취소", style: "destructive", onPress: async () => {
        try { await apiFetch(`/users/me/customer-registrations/${r.id}`, { method: "DELETE" }); } catch { /* 이미 로그인했거나 지워진 경우 */ }
        load();
      } },
    ]);
  };

  return (
    <View style={s.container}>
      <TextInput
        value={search} onChangeText={setSearch}
        placeholder="이름 / 전화번호 / 이메일 검색"
        style={s.searchInput}
      />
      <ScrollView refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}>
        {/* 등록해 두었고 고객이 아직 앱에 들어오지 않은 등록 */}
        {pending.length > 0 && (
          <View style={s.pendingBox}>
            <Text style={s.pendingTitle}>첫 로그인 대기 {pending.length}</Text>
            {pending.map(r => (
              <View key={r.id} style={s.pendingRow}>
                <View style={{ flex: 1 }}>
                  <Text style={s.pendingName}>{r.display_name}</Text>
                  <Text style={s.detail}>{r.email}</Text>
                </View>
                <Pressable onPress={() => cancelPending(r)} hitSlop={8}><Text style={s.pendingCancel}>등록 취소</Text></Pressable>
              </View>
            ))}
          </View>
        )}
        {filtered.length === 0 ? (
          <View style={s.empty}><Text style={s.emptyText}>담당 고객이 없습니다.</Text></View>
        ) : filtered.map(c => (
          <Pressable key={c.id} style={s.card} onPress={() => router.push(`/customer/${c.id}` as never)}>
            <View style={s.avatar}>
              <Text style={s.avatarText}>{c.display_name.charAt(0)}</Text>
            </View>
            <View style={s.info}>
              <Text style={s.name}>{c.display_name}</Text>
              {c.phone && <Text style={s.detail}>{c.phone}</Text>}
              {c.email && <Text style={s.detail}>{c.email}</Text>}
              {c.lesson_purpose && <Text style={s.purpose} numberOfLines={1}>{c.lesson_purpose}</Text>}
            </View>
            <Text style={s.arrow}>›</Text>
          </Pressable>
        ))}
      </ScrollView>

      {/* 고객 등록 모달 */}
      <Modal visible={isOpen} transparent animationType="fade" onRequestClose={handleClose}>
        <Pressable style={s.overlay} onPress={handleClose}>
          <Pressable style={s.sheet} onPress={() => {}}>
            <View style={s.sheetHeader}>
              <Text style={s.sheetTitle}>고객 등록</Text>
              <Pressable onPress={handleClose}>
                <Ionicons name="close" size={22} color="#55605a" />
              </Pressable>
            </View>

            <ScrollView style={s.formScroll} keyboardShouldPersistTaps="handled">
              <Text style={s.label}>이름</Text>
              <TextInput style={s.input} placeholder="이름" value={form.name} onChangeText={t => set({ name: t })} maxLength={40} editable={!loading} />

              <Text style={s.label}>이메일</Text>
              <TextInput
                style={s.input} placeholder="customer@example.com" value={form.email} onChangeText={t => set({ email: t })}
                keyboardType="email-address" autoCapitalize="none" autoCorrect={false} editable={!loading}
              />
              <Text style={s.hint}>고객이 앱에 들어올 때 이 이메일로 인증 코드를 받습니다</Text>

              <Text style={s.label}>전화번호 (선택)</Text>
              <TextInput style={s.input} placeholder="010-0000-0000" value={form.phone} onChangeText={t => set({ phone: t })} keyboardType="phone-pad" maxLength={20} editable={!loading} />

              <Text style={s.label}>생년월일 (선택)</Text>
              <TextInput style={s.input} placeholder="2010-03-15" value={form.birth} onChangeText={t => set({ birth: t })} keyboardType="numbers-and-punctuation" maxLength={10} editable={!loading} />

              <Text style={s.label}>성별 (선택)</Text>
              <View style={s.chips}>
                {GENDERS.map(([value, label]) => (
                  <Pressable key={value} style={[s.chip, form.gender === value && s.chipOn]} onPress={() => set({ gender: form.gender === value ? "" : value })} disabled={loading}>
                    <Text style={[s.chipText, form.gender === value && s.chipTextOn]}>{label}</Text>
                  </Pressable>
                ))}
              </View>

              <Text style={s.label}>레슨 목적 (선택)</Text>
              <TextInput style={s.input} placeholder="예: 스윙 교정" value={form.purpose} onChangeText={t => set({ purpose: t })} maxLength={500} editable={!loading} />

              {needsGuardian && (
                <Pressable style={s.guardianRow} onPress={() => set({ guardian: !form.guardian })} disabled={loading} accessibilityRole="checkbox" accessibilityState={{ checked: form.guardian }}>
                  <View style={[s.box, form.guardian && s.boxOn]}>{form.guardian && <Ionicons name="checkmark" size={16} color="#fff" />}</View>
                  <Text style={s.guardianText}>만 14세 미만 고객입니다. 법정대리인(보호자)에게 개인정보 수집·이용 동의를 받았습니다</Text>
                </Pressable>
              )}
            </ScrollView>

            {errorMsg ? <Text style={s.error}>{errorMsg}</Text> : null}

            <Pressable
              style={[s.btn, loading && s.btnDisabled]}
              onPress={handleRegister}
              disabled={loading}
            >
              {loading
                ? <ActivityIndicator color="#fff" size="small" />
                : <Text style={s.btnText}>등록</Text>
              }
            </Pressable>
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: "#eef2ec" },
  searchInput: { margin: 16, padding: 12, backgroundColor: "#fff", borderRadius: 10, borderWidth: 1, borderColor: "#dde2de", fontSize: 15, fontFamily: "NotoSansKR_400Regular" },
  empty: { padding: 40, alignItems: "center" },
  emptyText: { color: "#6b7872" },
  card: { backgroundColor: "#fff", marginHorizontal: 16, marginBottom: 8, borderRadius: 12, padding: 16, flexDirection: "row", alignItems: "center", gap: 12, elevation: 1 },
  avatar: { width: 44, height: 44, borderRadius: 22, backgroundColor: "#eef1ee", alignItems: "center", justifyContent: "center" },
  avatarText: { fontSize: 18, fontFamily: "NotoSansKR_700Bold", color: "#111715" },
  info: { flex: 1 },
  name: { fontSize: 16, fontFamily: "NotoSansKR_500Medium", color: "#111715" },
  detail: { fontSize: 13, fontFamily: "NotoSansKR_400Regular", color: "#55605a", marginTop: 1 },
  purpose: { fontSize: 12, fontFamily: "NotoSansKR_400Regular", color: "#6b7872", marginTop: 4 },
  arrow: { fontSize: 20, fontFamily: "NotoSansKR_400Regular", color: "#cdd3cf" },
  // 모달
  overlay: { flex: 1, backgroundColor: "rgba(0,0,0,0.4)", justifyContent: "center", alignItems: "center" },
  sheet: { width: "88%", backgroundColor: "#fff", borderRadius: 16, padding: 24 },
  sheetHeader: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 20 },
  sheetTitle: { fontSize: 18, fontFamily: "NotoSansKR_700Bold", color: "#111715" },
  label: { fontSize: 13, fontFamily: "NotoSansKR_500Medium", color: "#55605a", marginBottom: 6 },
  input: { borderWidth: 1, borderColor: "#cdd3cf", borderRadius: 10, padding: 12, fontSize: 15, fontFamily: "NotoSansKR_400Regular", marginBottom: 8 },
  error: { fontSize: 13, fontFamily: "NotoSansKR_400Regular", color: "#a32116", marginBottom: 8, marginTop: 8 },
  formScroll: { maxHeight: 420 },
  hint: { fontSize: 12, fontFamily: "NotoSansKR_400Regular", color: "#55605a", marginBottom: 12, marginTop: -4 },
  chips: { flexDirection: "row", gap: 8, marginBottom: 12 },
  chip: { paddingHorizontal: 16, height: 36, borderRadius: 8, borderWidth: 1, borderColor: "#cdd3cf", alignItems: "center", justifyContent: "center" },
  chipOn: { backgroundColor: "#111715", borderColor: "#111715" },
  chipText: { fontSize: 14, fontFamily: "NotoSansKR_400Regular", color: "#55605a" },
  chipTextOn: { color: "#fff" },
  guardianRow: { flexDirection: "row", gap: 12, alignItems: "flex-start", backgroundColor: "#ffefd9", borderRadius: 10, padding: 12, marginTop: 4 },
  guardianText: { flex: 1, fontSize: 13, fontFamily: "NotoSansKR_400Regular", lineHeight: 19, color: "#8a4200" },
  box: { width: 24, height: 24, borderRadius: 6, borderWidth: 1, borderColor: "#cdd3cf", alignItems: "center", justifyContent: "center", backgroundColor: "#fff" },
  boxOn: { backgroundColor: "#111715", borderColor: "#111715" },
  pendingBox: { marginHorizontal: 16, marginBottom: 12, backgroundColor: "#fff", borderRadius: 12, borderWidth: 1, borderColor: "#dde2de", paddingHorizontal: 16, paddingTop: 12 },
  pendingTitle: { fontSize: 13, fontFamily: "NotoSansKR_400Regular", color: "#55605a", marginBottom: 4 },
  pendingRow: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 12, borderTopWidth: 1, borderTopColor: "#f4f6f4" },
  pendingName: { fontSize: 15, fontFamily: "NotoSansKR_500Medium", color: "#111715" },
  pendingCancel: { fontSize: 13, fontFamily: "NotoSansKR_400Regular", color: "#a32116" },
  btn: { backgroundColor: "#111715", borderRadius: 10, padding: 16, alignItems: "center", marginTop: 4 },
  btnDisabled: { opacity: 0.6 },
  btnText: { color: "#fff", fontFamily: "NotoSansKR_700Bold", fontSize: 15 },
});
