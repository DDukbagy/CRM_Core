// 고객 상세: 고객 정보, 발급한 수강권
import { useEffect, useState } from "react";
import { PassBar } from "@/components/PassBar";
import { View, Text, ScrollView, StyleSheet } from "react-native";
import { useLocalSearchParams } from "expo-router";
import { apiFetch } from "@/lib/api";
import type { UserRead, CustomerPassRead } from "@/types/api";

export default function CustomerDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const [customer, setCustomer] = useState<UserRead | null>(null);
  // 이 고객에게 발급한 수강권
  const [passes, setPasses] = useState<CustomerPassRead[]>([]);

  useEffect(() => {
    Promise.all([
      apiFetch<UserRead>(`/users/${id}`),
      apiFetch<CustomerPassRead[]>(`/passes/customer-passes?customer_id=${id}`),
    ]).then(([u, p]) => { setCustomer(u); setPasses(p); }).catch(() => {});
  }, [id]);

  if (!customer) return <View style={s.center}><Text>불러오는 중...</Text></View>;

  const active = passes.filter(p => p.status === "ACTIVE");
  const inactive = passes.filter(p => p.status !== "ACTIVE");

  return (
    <ScrollView style={s.container}>
      {/* 기본 정보 */}
      <View style={s.card}>
        <Text style={s.name}>{customer.display_name}</Text>
        {customer.phone && <Row label="전화번호" value={customer.phone} />}
        {customer.email && <Row label="이메일" value={customer.email} />}
        {customer.gender && <Row label="성별" value={customer.gender} />}
        {customer.birth_date && <Row label="생년월일" value={customer.birth_date} />}
        {customer.lesson_purpose && <Row label="레슨 목표" value={customer.lesson_purpose} />}
      </View>

      {/* 활성 수강권 */}
      <Text style={s.section}>활성 수강권 ({active.length})</Text>
      {active.length === 0
        ? <View style={s.emptyBox}><Text style={s.emptyText}>활성 수강권이 없습니다.</Text></View>
        : active.map(p => <PassCard key={p.id} p={p} />)
      }

      {inactive.length > 0 && (
        <>
          <Text style={s.section}>만료/비활성 수강권 ({inactive.length})</Text>
          {inactive.map(p => <PassCard key={p.id} p={p} />)}
        </>
      )}
    </ScrollView>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <View style={s.row}>
      <Text style={s.rowLabel}>{label}</Text>
      <Text style={s.rowValue}>{value}</Text>
    </View>
  );
}

const PASS_STATUS_LABEL: Record<string, string> = { COMPLETED: "완료", EXPIRED: "만료", CANCELLED: "취소" };

function PassCard({ p }: { p: CustomerPassRead }) {
  const active = p.status === "ACTIVE";
  return (
    <View style={[s.memCard, !active && s.memCardInactive]}>
      <View style={s.memHeader}>
        <Text style={s.memType}>{p.pass_name}</Text>
        {!active && <Text style={s.inactiveTag}>{PASS_STATUS_LABEL[p.status] ?? "비활성"}</Text>}
      </View>
      <Text style={s.memInfo}>잔여 {p.sessions_remaining} / {p.sessions_total}회</Text>
      <PassBar total={p.sessions_total} used={p.sessions_used} size="sm" />
      {p.note && <Text style={s.memNotes}>{p.note}</Text>}
    </View>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: "#eef2ec" },
  center: { flex: 1, alignItems: "center", justifyContent: "center" },
  card: { backgroundColor: "#fff", margin: 16, marginBottom: 8, borderRadius: 12, padding: 16, elevation: 1 },
  name: { fontSize: 20, fontFamily: "NotoSansKR_700Bold", marginBottom: 12 },
  row: { flexDirection: "row", marginBottom: 6 },
  rowLabel: { width: 90, fontSize: 13, fontFamily: "NotoSansKR_400Regular", color: "#55605a" },
  rowValue: { flex: 1, fontSize: 13, fontFamily: "NotoSansKR_400Regular", color: "#111715" },
  rowBetween: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 8 },
  sectionLabel: { fontSize: 15, fontFamily: "NotoSansKR_500Medium" },
  toggle: { paddingHorizontal: 16, paddingVertical: 6, borderRadius: 10, backgroundColor: "#dde2de" },
  toggleOn: { backgroundColor: "#111715" },
  badge: { paddingHorizontal: 12, paddingVertical: 4, borderRadius: 10 },
  badgeOn: { backgroundColor: "#eef1ee" },
  badgeOff: { backgroundColor: "#f4f6f4" },
  badgeText: { fontSize: 13, fontFamily: "NotoSansKR_500Medium" },
  badgeTextOn: { color: "#111715" },
  badgeTextOff: { color: "#6b7872" },
  hint: { fontSize: 12, fontFamily: "NotoSansKR_400Regular", color: "#6b7872", lineHeight: 18 },
  section: { fontSize: 15, fontFamily: "NotoSansKR_500Medium", paddingHorizontal: 16, paddingTop: 12, paddingBottom: 6 },
  emptyBox: { margin: 16, padding: 20, backgroundColor: "#fff", borderRadius: 12, alignItems: "center" },
  emptyText: { color: "#6b7872" },
  memCard: { backgroundColor: "#fff", marginHorizontal: 16, marginBottom: 8, borderRadius: 10, padding: 16, elevation: 1 },
  memCardInactive: { opacity: 0.55 },
  memHeader: { flexDirection: "row", alignItems: "center", gap: 8, marginBottom: 6 },
  memType: { fontSize: 14, fontFamily: "NotoSansKR_700Bold", color: "#111715" },
  inactiveTag: { fontSize: 11, fontFamily: "NotoSansKR_400Regular", backgroundColor: "#fde8e6", color: "#a32116", paddingHorizontal: 6, paddingVertical: 2, borderRadius: 4 },
  memInfo: { fontSize: 15, fontFamily: "NotoSansKR_500Medium", color: "#111715", marginBottom: 2 },
  memNotes: { fontSize: 12, fontFamily: "NotoSansKR_400Regular", color: "#6b7872", marginTop: 4 },
});
