// 앱 글꼴: Noto Sans KR (굵기마다 글꼴 이름이 다르다). 화면 스타일은 fontWeight 대신 이 이름을 fontFamily 로 쓴다
import { useFonts } from "expo-font";
import { NotoSansKR_400Regular, NotoSansKR_500Medium, NotoSansKR_700Bold } from "@expo-google-fonts/noto-sans-kr";

export const FONT = { regular: "NotoSansKR_400Regular", medium: "NotoSansKR_500Medium", bold: "NotoSansKR_700Bold" } as const;

/** 글꼴을 불러온다. 다 불러왔거나 불러오지 못했으면(기기 기본 글꼴로 보여 준다) true */
export function useAppFonts(): boolean {
  const [loaded, error] = useFonts({ NotoSansKR_400Regular, NotoSansKR_500Medium, NotoSansKR_700Bold });
  return loaded || !!error;
}
