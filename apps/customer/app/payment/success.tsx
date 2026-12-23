// 결제창에서 돌아온 화면: 토스가 붙여 준 값(paymentKey·orderId·amount)으로 백엔드에 승인을 요청한다
import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { apiFetch } from "@/lib/api";
import type { PaymentRead } from "@/types/api";

export default function PaymentSuccessScreen() {
  const router = useRouter();
  const { paymentKey, orderId, amount } = useLocalSearchParams<{ paymentKey?: string; orderId?: string; amount?: string }>();
  const [state, setState] = useState<{ kind: "loading" } | { kind: "done"; payment: PaymentRead } | { kind: "error"; message: string }>({ kind: "loading" });
  const asked = useRef(false);

  useEffect(() => {
    if (asked.current) return;
    asked.current = true;
    if (!paymentKey || !orderId || !amount) {
      setState({ kind: "error", message: "결제 정보가 없습니다." });
      return;
    }
    apiFetch<PaymentRead>("/payments/toss/confirm", {
      method: "POST",
      body: { payment_key: paymentKey, order_id: orderId, amount: Number(amount) },
    })
      .then(payment => setState({ kind: "done", payment }))
      .catch((e: unknown) => setState({ kind: "error", message: e instanceof Error ? e.message : "결제 승인에 실패했습니다." }));
  }, [paymentKey, orderId, amount]);

  return (
    <View style={s.wrap}>
      {state.kind === "loading" && (
        <>
          <ActivityIndicator size="large" color="#111715" />
          <Text style={s.body}>결제를 확인하고 있습니다</Text>
        </>
      )}
      {state.kind === "done" && (
        <>
          <Text style={s.title}>결제가 완료되었습니다</Text>
          <Text style={s.body}>{state.payment.amount.toLocaleString()}원 · 수강권이 발급되었습니다</Text>
        </>
      )}
      {state.kind === "error" && (
        <>
          <Text style={s.title}>결제를 완료하지 못했습니다</Text>
          <Text style={s.body}>{state.message}</Text>
        </>
      )}
      {state.kind !== "loading" && (
        <Pressable style={s.btn} onPress={() => router.replace("/(tabs)/passes" as any)}>
          <Text style={s.btnTxt}>수강권으로 돌아가기</Text>
        </Pressable>
      )}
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
