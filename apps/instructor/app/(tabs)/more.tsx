// 더보기: 하단 탭에 없는 화면으로 가는 목록
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";

const GROUPS: { title: string; items: { label: string; sub: string; icon: keyof typeof Ionicons.glyphMap; href: string }[] }[] = [
  { title: "레슨", items: [
    { label: "레슨노트", sub: "고객별 노트 작성과 공유", icon: "document-text-outline", href: "/(tabs)/notes" },
    { label: "수강권 관리", sub: "수강권 상품과 발급 현황", icon: "ticket-outline", href: "/passes" },
  ] },
  { title: "알리기", items: [
    { label: "글쓰기", sub: "게시글과 프로모션", icon: "create-outline", href: "/(tabs)/posts" },
  ] },
  { title: "운영", items: [
    { label: "매출", sub: "결제 기록", icon: "bar-chart-outline", href: "/(tabs)/revenue" },
    { label: "운영 현황", sub: "매출 분석과 프로모션", icon: "stats-chart-outline", href: "/business" },
  ] },
  { title: "계정", items: [
    { label: "내 정보", sub: "프로필, 정기 휴무, 로그아웃", icon: "person-outline", href: "/(tabs)/profile" },
  ] },
];

export default function MoreScreen() {
  const router = useRouter();
  return (
    <ScrollView style={s.screen} contentContainerStyle={s.content}>
      <Text style={s.title}>더보기</Text>
      {GROUPS.map(group => (
        <View key={group.title}>
          <Text style={s.groupTitle}>{group.title}</Text>
          <View style={s.card}>
            {group.items.map((item, i) => (
              <Pressable key={item.href} style={[s.row, i > 0 && s.rowLine]} onPress={() => router.push(item.href as never)} accessibilityRole="button">
                <Ionicons name={item.icon} size={20} color="#55605a" />
                <View style={{ flex: 1 }}>
                  <Text style={s.label}>{item.label}</Text>
                  <Text style={s.sub}>{item.sub}</Text>
                </View>
                <Ionicons name="chevron-forward" size={18} color="#55605a" />
              </Pressable>
            ))}
          </View>
        </View>
      ))}
    </ScrollView>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: "#eef2ec" },
  content: { paddingTop: 60, paddingBottom: 40 },
  title: { fontSize: 26, lineHeight: 34, fontFamily: "NotoSansKR_700Bold", color: "#111715", letterSpacing: -0.5, paddingHorizontal: 20, paddingBottom: 8 },
  groupTitle: { fontSize: 13, fontFamily: "NotoSansKR_400Regular", color: "#55605a", paddingHorizontal: 20, paddingTop: 20, paddingBottom: 8 },
  card: { marginHorizontal: 16, backgroundColor: "#fff", borderRadius: 14, borderWidth: 1, borderColor: "#dde2de", paddingHorizontal: 16 },
  row: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 64, paddingVertical: 12 },
  rowLine: { borderTopWidth: 1, borderTopColor: "#eef1ee" },
  label: { fontSize: 15, fontFamily: "NotoSansKR_500Medium", color: "#111715" },
  sub: { fontSize: 12, fontFamily: "NotoSansKR_400Regular", color: "#55605a", marginTop: 2 },
});
