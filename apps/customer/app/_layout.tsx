// 앱 루트: 로그인 상태에 따라 화면 이동, Sentry, 푸시 알림 등록
import * as Sentry from "@sentry/react-native";
import { useAppFonts } from "@/lib/fonts";
import { Stack, useRouter, useSegments } from "expo-router";
import { useEffect, useState } from "react";
import { View, ActivityIndicator } from "react-native";
import { supabase } from "@/lib/supabase";
import { configureForegroundNotifications, registerPushToken, subscribeNotificationTaps } from "@/lib/push";
import type { Session } from "@supabase/supabase-js";
import { apiFetch } from "@/lib/api";
import { onConsentDone } from "@/lib/consent";
import type { ConsentStatus } from "@/types/api";

const SENTRY_DSN = process.env.EXPO_PUBLIC_SENTRY_DSN;
if (SENTRY_DSN) {
  Sentry.init({
    dsn: SENTRY_DSN,
    environment: process.env.EXPO_PUBLIC_APP_ENV ?? "development",
    tracesSampleRate: 0.1,
  });
}

configureForegroundNotifications();

export default function RootLayout() {
  const router = useRouter();
  const segments = useSegments();
  const [session, setSession] = useState<Session | null | undefined>(undefined);
  const fontsReady = useAppFonts();
  // 약관·개인정보 처리에 동의했는지. null = 아직 모름(확인 중이거나 확인 실패) → 막지 않는다
  const [consented, setConsented] = useState<boolean | null>(null);

  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => {
      setSession(session);
    });

    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      setSession(session);
    });

    return () => subscription.unsubscribe();
  }, []);

  useEffect(() => {
    if (session === undefined) return;

    const inAuthGroup = segments[0] === "(auth)";
    if ((segments[0] as string) === "legal") return;  // 약관·개인정보처리방침은 로그인과 상관없이 볼 수 있다
    // 동의하지 않은 고객은 동의 화면부터 (처음 들어왔거나 문서가 바뀐 경우)
    if (session && consented === false && (segments[0] as string) !== "onboarding") {
      router.replace("/onboarding" as any);
      return;
    }
    if (session && inAuthGroup && consented !== false) {
      router.replace("/(tabs)");
    }
    if (!session && !inAuthGroup) {
      router.replace("/(auth)/login" as any);
    }
  }, [session, segments, router, consented]);

  // 로그인되면 동의 상태를 확인한다. 동의 화면이 끝나면 알림을 받아 바로 반영한다
  const sessionUserId = session?.user.id;
  useEffect(() => {
    if (!sessionUserId) { setConsented(null); return; }
    let alive = true;
    apiFetch<ConsentStatus>("/consents/me")
      .then(c => { if (alive) setConsented(c.all_agreed); })
      .catch(() => { if (alive) setConsented(null); });
    const off = onConsentDone(() => setConsented(true));
    return () => { alive = false; off(); };
  }, [sessionUserId]);

  // 로그인된 사용자마다 한 번 푸시 토큰 등록 (앱을 로그인 상태로 다시 열 때도 포함)
  const userId = session?.user.id;
  useEffect(() => {
    if (userId) registerPushToken();
  }, [userId]);

  // 알림을 누르면 해당 예약 상세로 이동 (로그인 상태에서만)
  useEffect(() => {
    if (!userId) return;
    return subscribeNotificationTaps((route) => router.push(route as any));
  }, [userId, router]);

  if (session === undefined || !fontsReady) {
    return (
      <View style={{ flex: 1, alignItems: "center", justifyContent: "center" }}>
        <ActivityIndicator />
      </View>
    );
  }

  return (
    <Stack>
      <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
      <Stack.Screen name="(auth)/login" options={{ headerShown: false }} />
      <Stack.Screen name="onboarding" options={{ headerShown: false, gestureEnabled: false }} />
      <Stack.Screen name="booking/[id]" options={{ title: "예약 상세" }} />
      <Stack.Screen name="legal/[key]" options={{ title: "", headerBackTitle: "뒤로" }} />
      <Stack.Screen name="edit-profile" options={{ headerShown: false, animation: "none" }} />
      <Stack.Screen name="payment/success" options={{ title: "결제" }} />
      <Stack.Screen name="payment/fail" options={{ title: "결제" }} />
    </Stack>
  );
}
