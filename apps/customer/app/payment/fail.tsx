// 결제창에서 실패·취소로 돌아온 화면: 토스가 붙여 준 오류 문구를 보여 준다 (승인 전이므로 결제된 것은 없다)
import { Pressable, StyleSheet, Text, View } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";

export default function PaymentFailScreen() {
  const router = useRouter();
  const { message } = useLocalSearchParams<{ code?: string; message?: string }>();
  return (
    <View style={s.wrap}>
      <Text style={s.title}>결제가 취소되었습니다</Text>
      <Text style={s.body}>{message || "결제를 완료하지 못했습니다. 결제된 금액은 없습니다."}</Text>
      <Pressable style={s.btn} onPress={() => router.replace("/(tabs)/passes" as any)}>
        <Text style={s.btnTxt}>수강권으로 돌아가기</Text>
      </Pressable>
    </View>
  );
}

const s = StyleSheet.create({
  wrap: { flex: 1, alignItems: "center", justifyContent: "center", padding: 24, backgroundColor: "#eef2ec", gap: 12 },
  title: { fontSize: 20, fontFamily: "NotoSansKR_700Bold", color: "#111715", textAlign: "center" },
  body: { fontSize: 14, fontFamily: "NotoSansKR_400Regular", color: "#55605a", textAlign: "center" },
  btn: { marginTop: 12, backgroundColor: "#111715", borderRadius: 12, paddingVertical: 14, paddingHorizontal: 24 },
  btnTxt: { color: "#fff", fontSize: 15, fontFamily: "NotoSansKR_700Bold" },
});
