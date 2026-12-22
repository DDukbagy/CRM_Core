// 환경 설정 (EXPO_PUBLIC_ 변수)
export const config = {
  // 끝의 "/" 는 떼어 낸다 (붙어 있으면 "//users/me" 처럼 요청되어 404)
  apiBaseUrl: (process.env.EXPO_PUBLIC_API_BASE_URL ?? "http://localhost:8000").replace(/\/+$/, ""),
  supabaseUrl: process.env.EXPO_PUBLIC_SUPABASE_URL ?? "",
  supabaseAnonKey: process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? "",
  // 토스페이먼츠 클라이언트 키 (test_ck_... 공개해도 되는 키). 없으면 결제 버튼이 보이지 않는다
  tossClientKey: process.env.EXPO_PUBLIC_TOSS_CLIENT_KEY ?? "",
};
