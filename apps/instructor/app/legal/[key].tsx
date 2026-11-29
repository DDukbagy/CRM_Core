// 이용약관·개인정보처리방침 보기 (/legal/terms, /legal/privacy). 로그인 전에도 열 수 있다
// 본문은 백엔드 한 곳에 있다 (GET /legal/{key}). 내용을 고쳐도 앱을 다시 빌드하지 않는다
import { useEffect, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { Stack, useLocalSearchParams } from "expo-router";
import { apiFetch } from "@/lib/api";
import type { LegalBlock, LegalDocument } from "@/types/api";

const TITLES: Record<string, string> = { terms: "이용약관", privacy: "개인정보처리방침" };

function Block({ block }: { block: LegalBlock }) {
  if (block.type === "list") {
    return (
      <View style={s.list}>
        {(block.items ?? []).map((item, i) => (
          <View key={i} style={s.listRow}>
            <Text style={s.bullet}>•</Text>
            <Text style={[s.body, { flex: 1 }]}>{item}</Text>
          </View>
        ))}
      </View>
    );
  }
  if (block.type === "table") {
    // 좁은 화면에서는 표 대신 줄마다 "머리글: 값" 카드로 보여 준다
    const header = block.header ?? [];
    return (
      <View style={s.table}>
        {(block.rows ?? []).map((row, r) => (
          <View key={r} style={[s.tableRow, r > 0 && s.tableRowLine]}>
            {row.map((cell, c) => (
              <View key={c} style={s.cell}>
                <Text style={s.cellLabel}>{header[c] ?? ""}</Text>
                <Text style={s.cellValue}>{cell}</Text>
              </View>
            ))}
          </View>
        ))}
      </View>
    );
  }
  return <Text style={s.body}>{block.text}</Text>;
}

export default function LegalScreen() {
  const { key } = useLocalSearchParams<{ key: string }>();
  const [doc, setDoc] = useState<LegalDocument | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let alive = true;
    setFailed(false);
    apiFetch<LegalDocument>(`/legal/${key}`, { requireAuth: false })
      .then(d => { if (alive) setDoc(d); })
      .catch(() => { if (alive) setFailed(true); });
    return () => { alive = false; };
  }, [key, attempt]);

  return (
    <View style={s.screen}>
      <Stack.Screen options={{ title: doc?.title ?? TITLES[key] ?? "문서" }} />
      {failed ? (
        <View style={s.center}>
          <Text style={s.failText}>문서를 불러오지 못했습니다.</Text>
          <Pressable style={s.retryBtn} onPress={() => setAttempt(n => n + 1)}>
            <Text style={s.retryText}>다시 시도</Text>
          </Pressable>
        </View>
      ) : !doc ? (
        <View style={s.center}><ActivityIndicator /></View>
      ) : (
        <ScrollView contentContainerStyle={s.content}>
          <Text style={s.title}>{doc.title}</Text>
          <Text style={s.meta}>시행일 {doc.effective_date} · 버전 {doc.version}</Text>
          {doc.is_draft && <Text style={s.draft}>초안입니다. 운영자 정보와 시행일이 정해지면 확정됩니다.</Text>}
          {doc.sections.map((section, i) => (
            <View key={i} style={s.section}>
              {section.heading && <Text style={s.heading}>{section.heading}</Text>}
              {section.blocks.map((block, j) => <Block key={j} block={block} />)}
            </View>
          ))}
        </ScrollView>
      )}
    </View>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: "#fff" },
  center: { flex: 1, alignItems: "center", justifyContent: "center", gap: 12, padding: 24 },
  content: { padding: 20, paddingBottom: 48 },
  title: { fontSize: 22, fontFamily: "NotoSansKR_700Bold", color: "#111715" },
  meta: { fontSize: 12, fontFamily: "NotoSansKR_400Regular", color: "#55605a", marginTop: 6 },
  draft: { marginTop: 16, backgroundColor: "#ffefd9", color: "#8a4200", fontSize: 13, fontFamily: "NotoSansKR_400Regular", lineHeight: 19, padding: 12, borderRadius: 8, overflow: "hidden" },
  section: { marginTop: 24, gap: 10 },
  heading: { fontSize: 16, fontFamily: "NotoSansKR_700Bold", color: "#111715" },
  body: { fontSize: 14, fontFamily: "NotoSansKR_400Regular", lineHeight: 22, color: "#55605a" },
  list: { gap: 6 },
  listRow: { flexDirection: "row", gap: 8 },
  bullet: { fontSize: 14, fontFamily: "NotoSansKR_400Regular", lineHeight: 22, color: "#6b7872" },
  table: { borderWidth: 1, borderColor: "#dde2de", borderRadius: 10 },
  tableRow: { padding: 12, gap: 8 },
  tableRowLine: { borderTopWidth: 1, borderTopColor: "#dde2de" },
  cell: { gap: 2 },
  cellLabel: { fontSize: 11, fontFamily: "NotoSansKR_400Regular", color: "#55605a" },
  cellValue: { fontSize: 14, fontFamily: "NotoSansKR_400Regular", lineHeight: 21, color: "#55605a" },
  failText: { fontSize: 14, fontFamily: "NotoSansKR_400Regular", color: "#55605a" },
  retryBtn: { paddingHorizontal: 16, paddingVertical: 10, borderRadius: 8, borderWidth: 1, borderColor: "#cdd3cf" },
  retryText: { fontSize: 14, fontFamily: "NotoSansKR_400Regular", color: "#55605a" },
});
