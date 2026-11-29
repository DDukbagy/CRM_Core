// 스토어 탭 (준비 중)
import { View, Text, StyleSheet } from "react-native";
import { Ionicons } from "@expo/vector-icons";

export default function StoreScreen() {
  return (
    <View style={s.container}>
      <Ionicons name="bag-outline" color="#6b7872" style={s.icon} />
      <Text style={s.title}>스토어</Text>
      <Text style={s.sub}>준비 중입니다</Text>
    </View>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: "#eef2ec", gap: 10 },
  icon: { fontSize: 52, fontFamily: "NotoSansKR_400Regular" },
  title: { fontSize: 20, fontFamily: "NotoSansKR_700Bold", color: "#111715" },
  sub: { fontSize: 14, fontFamily: "NotoSansKR_400Regular", color: "#6b7872" },
});
