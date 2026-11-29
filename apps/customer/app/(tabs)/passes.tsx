// 수강권 탭: 내 수강권, 담당 강사의 수강권 상품과 진행 중인 프로모션
import { useCallback, useState } from "react";
import { Ionicons } from "@expo/vector-icons";
import { View, Text, ScrollView, Pressable, Modal, StyleSheet, ActivityIndicator } from "react-native";
import { appAlert } from "@/lib/alert";
import { useFocusEffect } from "expo-router";
import { apiFetch } from "@/lib/api";
import { PassBar } from "@/components/PassBar";
import type { CustomerPassRead, PassTypeRead, PromotionRead, UserRead } from "@/types/api";

const STATUS_COLOR: Record<string, string> = {
  ACTIVE: "#111715", COMPLETED: "#55605a", EXPIRED: "#8a4200", CANCELLED: "#a32116",
};
const STATUS_LABEL: Record<string, string> = {
  ACTIVE: "진행중", COMPLETED: "완료", EXPIRED: "만료", CANCELLED: "취소",
};

function discountLabel(p: PromotionRead) {
  if (p.discount_type === "PERCENT") return `${p.discount_value}% 할인`;
  if (p.discount_type === "AMOUNT") return `${p.discount_value.toLocaleString()}원 할인`;
  return "이벤트";
}

export default function PassesScreen() {
  const [passes, setPasses] = useState<CustomerPassRead[]>([]);
  const [managerId, setManagerId] = useState<string | null>(null);
  const [instructorInfo, setInstructorInfo] = useState<UserRead | null>(null);
  const [availableTypes, setAvailableTypes] = useState<PassTypeRead[]>([]);
  // 담당 강사의 진행 중인 할인·이벤트 (결제 연동 전 안내용)
  const [promotions, setPromotions] = useState<PromotionRead[]>([]);
  const [loading, setLoading] = useState(true);
  const [modalPass, setModalPass] = useState<CustomerPassRead | null>(null);

  useFocusEffect(useCallback(() => { load(); }, []));

  // 첫 방문만 전체 로딩 표시(초기값 true), 다시 들어오면 기존 내용을 보여 둔 채 새로 불러온다
  async function load() {
    try {
      const [passData, meData] = await Promise.all([
        apiFetch<CustomerPassRead[]>("/passes/me"),
        apiFetch<UserRead>("/users/me"),
      ]);
      const myPasses = Array.isArray(passData) ? passData : [];
      setPasses(myPasses);

      const mid = meData.manager_id ?? null;
      setManagerId(mid);

      if (mid) {
        const [types, instructor, promos] = await Promise.all([
          apiFetch<PassTypeRead[]>(`/passes/instructor/${mid}/types`),
          apiFetch<UserRead>(`/users/${mid}`),
          apiFetch<PromotionRead[]>(`/promotions/instructor/${mid}`).catch(() => [] as PromotionRead[]),
        ]);
        setPromotions(Array.isArray(promos) ? promos : []);
        setAvailableTypes(Array.isArray(types) ? types.filter(t => t.is_active) : []);
        setInstructorInfo(instructor ?? null);
      } else {
        setAvailableTypes([]);
        setInstructorInfo(null);
        setPromotions([]);
      }
    } catch (e) {
      console.error("수강권 로드 실패:", e);
    } finally {
      setLoading(false);
    }
  }

  const activePass = passes.find(p => p.status === "ACTIVE") ?? null;

  if (loading) {
    return (
      <View style={s.center}>
        <ActivityIndicator size="large" color="#111715" />
      </View>
    );
  }

  if (!managerId) {
    return (
      <View style={s.center}>
        <Ionicons name="ticket-outline" color="#6b7872" style={s.emptyIcon} />
        <Text style={s.emptyTitle}>담당 강사가 없습니다</Text>
        <Text style={s.emptySub}>강사에게 문의하여 수강권을 발급받으세요</Text>
      </View>
    );
  }

  return (
    <View style={{ flex: 1, backgroundColor: "#eef2ec" }}>
      <ScrollView contentContainerStyle={{ paddingBottom: 40 }}>

        {/* 현재 받고 있는 레슨 */}
        {activePass && (
          <>
            <Text style={s.section}>현재 받고 있는 레슨</Text>
            <View style={s.activeCard}>
              <View style={s.activeTop}>
                <Text style={s.activeName}>{activePass.pass_name}</Text>
                <View style={s.activeBadge}>
                  <Text style={s.activeBadgeTxt}>진행중</Text>
                </View>
              </View>
              <Pressable onPress={() => setModalPass(activePass)} style={s.instructorRow}>
                <View style={s.dot} />
                <Text style={s.instructorRowName}>
                  {activePass.instructor?.display_name ?? "강사"}
                </Text>
                {activePass.instructor?.instructor_location ? (
                  <Text style={s.instructorRowLoc} numberOfLines={1}>
                    {activePass.instructor.instructor_location}
                  </Text>
                ) : null}
                <Text style={s.arrow}>상세 →</Text>
              </Pressable>
              <Text style={s.activeDuration}>회당 {activePass.duration_hours}시간 레슨</Text>
              <View style={s.progressWrap}>
                <PassBar total={activePass.sessions_total} used={activePass.sessions_used} />
                <Text style={s.progressTxt}>
                  {activePass.sessions_used} / {activePass.sessions_total}회 · 남은 횟수 {activePass.sessions_remaining}회
                </Text>
              </View>
            </View>
            <Pressable
              style={s.renewBtn}
              onPress={() =>
                appAlert("갱신 준비 중", "결제 기능 연동 후 이용 가능합니다.", [{ text: "확인" }])
              }
            >
              <Text style={s.renewBtnTxt}>갱신하기</Text>
            </Pressable>
          </>
        )}

        {/* 강사 프로필 */}
        <Text style={s.section}>강사 수강권</Text>
        {instructorInfo && (
          <View style={s.instructorCard}>
            <View style={s.avatar}>
              <Text style={s.avatarTxt}>{instructorInfo.display_name.charAt(0)}</Text>
            </View>
            <View style={{ flex: 1, gap: 4 }}>
              <Text style={s.instructorName}>{instructorInfo.display_name} 강사</Text>
              {instructorInfo.instructor_location ? (
                <Text style={s.instructorMeta}>{instructorInfo.instructor_location}</Text>
              ) : null}
              {instructorInfo.instructor_specialties ? (
                <Text style={s.instructorMeta}>{instructorInfo.instructor_specialties}</Text>
              ) : null}
              {instructorInfo.instructor_bio ? (
                <Text style={s.instructorBio}>{instructorInfo.instructor_bio}</Text>
              ) : null}
            </View>
          </View>
        )}

        {/* 진행 중인 할인·이벤트 */}
        {promotions.map(pr => (
          <View key={pr.id} style={s.promoCard}>
            <Text style={s.promoBadge}>{discountLabel(pr)}</Text>
            <Text style={s.promoTitle}>{pr.title}</Text>
            {pr.description ? <Text style={s.promoDesc}>{pr.description}</Text> : null}
            <Text style={s.promoPeriod}>~ {pr.end_date}까지{pr.pass_type_name ? ` · ${pr.pass_type_name}` : ""}</Text>
          </View>
        ))}

        {/* 수강권 상품 목록 */}
        {availableTypes.length === 0 ? (
          <View style={s.noTypesWrap}>
            <Text style={s.noTypesTxt}>등록된 수강권 상품이 없습니다</Text>
          </View>
        ) : (
          availableTypes.map((pt, idx) => (
            <View
              key={pt.id}
              style={[
                s.typeRow,
                idx === 0 && s.typeRowFirst,
                idx === availableTypes.length - 1 && s.typeRowLast,
              ]}
            >
              <View style={s.typeLeft}>
                <Text style={s.typeRowName}>{pt.name}</Text>
                <Text style={s.typeRowMeta}>
                  {`${pt.session_count}회 · 회당 ${pt.duration_hours}시간`}
                </Text>
                {pt.description ? (
                  <Text style={s.typeRowDesc}>{pt.description}</Text>
                ) : null}
              </View>
              {pt.price !== null && (() => {
                const promo = promotions.find(pr => pr.pass_type_id === pt.id && pr.discounted_price !== null);
                return promo ? (
                  <View style={{ alignItems: "flex-end" }}>
                    <Text style={s.typeRowPriceOld}>{pt.price.toLocaleString()}원</Text>
                    <Text style={s.typeRowPrice}>{promo.discounted_price!.toLocaleString()}원</Text>
                  </View>
                ) : (
                  <Text style={s.typeRowPrice}>{pt.price.toLocaleString()}원</Text>
                );
              })()}
            </View>
          ))
        )}

        {/* 결제 버튼 (수강권 목록 바로 아래) */}
        {availableTypes.length > 0 && (
          <Pressable
            style={s.buyBtn}
            onPress={() =>
              appAlert(
                "결제 준비 중",
                "현재 결제 기능을 준비하고 있습니다.\n강사에게 직접 문의해주세요.",
                [{ text: "확인" }]
              )
            }
          >
            <Text style={s.buyBtnTxt}>수강권 결제하기</Text>
          </Pressable>
        )}
      </ScrollView>

      {/* 강사 상세 모달 */}
      <Modal
        visible={modalPass !== null}
        animationType="slide"
        presentationStyle="pageSheet"
        onRequestClose={() => setModalPass(null)}
      >
        <View style={{ flex: 1, backgroundColor: "#eef2ec" }}>
          <View style={md.header}>
            <Text style={md.headerTitle}>강사 정보</Text>
            <Pressable onPress={() => setModalPass(null)} style={md.closeBtn}>
              <Text style={md.closeTxt}>✕</Text>
            </Pressable>
          </View>
          <ScrollView contentContainerStyle={{ padding: 20, paddingBottom: 40 }}>
            {modalPass?.instructor && (
              <View style={md.instructorCard}>
                <View style={md.avatar}>
                  <Text style={md.avatarTxt}>
                    {modalPass.instructor.display_name.charAt(0)}
                  </Text>
                </View>
                <View style={{ flex: 1, gap: 6 }}>
                  <Text style={md.instructorName}>{modalPass.instructor.display_name}</Text>
                  {modalPass.instructor.instructor_location ? (
                    <Text style={md.instructorMeta}>{modalPass.instructor.instructor_location}</Text>
                  ) : null}
                  {modalPass.instructor.instructor_specialties ? (
                    <Text style={md.instructorMeta}>{modalPass.instructor.instructor_specialties}</Text>
                  ) : null}
                  {modalPass.instructor.instructor_bio ? (
                    <Text style={md.instructorBio}>{modalPass.instructor.instructor_bio}</Text>
                  ) : null}
                </View>
              </View>
            )}
          </ScrollView>
        </View>
      </Modal>
    </View>
  );
}

const s = StyleSheet.create({
  promoCard: { marginHorizontal: 16, marginBottom: 10, padding: 16, borderRadius: 12, backgroundColor: "#ffefd9", borderWidth: 1, borderColor: "#f3d9b0" },
  promoBadge: { alignSelf: "flex-start", fontSize: 11, fontFamily: "NotoSansKR_700Bold", color: "#fff", backgroundColor: "#8a4200", paddingHorizontal: 8, paddingVertical: 2, borderRadius: 6, overflow: "hidden", marginBottom: 6 },
  promoTitle: { fontSize: 15, fontFamily: "NotoSansKR_700Bold", color: "#111715" },
  promoDesc: { fontSize: 13, fontFamily: "NotoSansKR_400Regular", color: "#55605a", marginTop: 2 },
  promoPeriod: { fontSize: 12, fontFamily: "NotoSansKR_400Regular", color: "#8a4200", marginTop: 6 },
  typeRowPriceOld: { fontSize: 12, fontFamily: "NotoSansKR_400Regular", color: "#6b7872", textDecorationLine: "line-through" },
  center: { flex: 1, alignItems: "center", justifyContent: "center", gap: 12 },
  emptyIcon: { fontSize: 52, fontFamily: "NotoSansKR_400Regular" },
  emptyTitle: { fontSize: 18, fontFamily: "NotoSansKR_700Bold", color: "#111715" },
  emptySub: { fontSize: 14, fontFamily: "NotoSansKR_400Regular", color: "#6b7872", textAlign: "center", paddingHorizontal: 40 },
  section: {
    fontSize: 13, fontFamily: "NotoSansKR_700Bold", color: "#55605a",
    paddingHorizontal: 16, paddingTop: 20, paddingBottom: 10,
    textTransform: "uppercase", letterSpacing: 0.6,
  },
  // 현재 수강권 카드
  activeCard: {
    backgroundColor: "#fff", borderRadius: 16, padding: 16,
    marginHorizontal: 16, marginBottom: 10,
    shadowColor: "#000", shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.07, shadowRadius: 6, elevation: 3,
  },
  activeTop: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 10 },
  activeName: { fontSize: 18, fontFamily: "NotoSansKR_700Bold", color: "#111715", flex: 1 },
  activeBadge: { backgroundColor: "#eef1ee", paddingHorizontal: 10, paddingVertical: 4, borderRadius: 10 },
  activeBadgeTxt: { fontSize: 12, fontFamily: "NotoSansKR_700Bold", color: "#111715" },
  instructorRow: {
    flexDirection: "row", alignItems: "center", gap: 6, marginBottom: 8,
    backgroundColor: "#eef2ec", borderRadius: 8, paddingHorizontal: 10, paddingVertical: 8,
  },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: "#111715" },
  instructorRowName: { fontSize: 14, fontFamily: "NotoSansKR_500Medium", color: "#111715" },
  instructorRowLoc: { fontSize: 12, fontFamily: "NotoSansKR_400Regular", color: "#6b7872", flex: 1 },
  arrow: { fontSize: 12, color: "#111715", fontFamily: "NotoSansKR_700Bold" },
  activeDuration: { fontSize: 13, fontFamily: "NotoSansKR_400Regular", color: "#55605a", marginBottom: 10 },
  progressWrap: { gap: 6 },
  track: { height: 8, backgroundColor: "#f4f6f4", borderRadius: 4, overflow: "hidden" },
  fill: { height: "100%", backgroundColor: "#111715", borderRadius: 4 },
  progressTxt: { fontSize: 12, fontFamily: "NotoSansKR_400Regular", color: "#55605a", textAlign: "right" },
  // 갱신 버튼
  renewBtn: {
    marginHorizontal: 16, marginBottom: 4,
    borderWidth: 1.5, borderColor: "#111715", borderRadius: 12,
    paddingVertical: 12, alignItems: "center",
  },
  renewBtnTxt: { fontSize: 14, fontFamily: "NotoSansKR_700Bold", color: "#111715" },
  // 강사 프로필 카드
  instructorCard: {
    flexDirection: "row", gap: 12,
    backgroundColor: "#fff", borderRadius: 12, padding: 16,
    marginHorizontal: 16, marginBottom: 2,
    shadowColor: "#000", shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.06, shadowRadius: 4, elevation: 2,
  },
  avatar: {
    width: 48, height: 48, borderRadius: 24,
    backgroundColor: "#111715", alignItems: "center", justifyContent: "center",
    flexShrink: 0,
  },
  avatarTxt: { fontSize: 20, fontFamily: "NotoSansKR_700Bold", color: "#fff" },
  instructorName: { fontSize: 15, fontFamily: "NotoSansKR_700Bold", color: "#111715" },
  instructorMeta: { fontSize: 12, fontFamily: "NotoSansKR_400Regular", color: "#55605a" },
  instructorBio: { fontSize: 12, fontFamily: "NotoSansKR_400Regular", color: "#55605a", lineHeight: 17, marginTop: 2 },
  // 수강권 목록 (리스트 형태)
  typeRow: {
    flexDirection: "row", alignItems: "flex-start",
    backgroundColor: "#fff", paddingHorizontal: 16, paddingVertical: 16,
    borderBottomWidth: 1, borderBottomColor: "#f4f6f4",
    marginHorizontal: 16,
  },
  typeRowFirst: { borderTopLeftRadius: 12, borderTopRightRadius: 12, marginTop: 8 },
  typeRowLast: { borderBottomLeftRadius: 12, borderBottomRightRadius: 12, borderBottomWidth: 0 },
  typeLeft: { flex: 1, gap: 4 },
  typeRowName: { fontSize: 15, fontFamily: "NotoSansKR_700Bold", color: "#111715" },
  typeRowMeta: { fontSize: 12, fontFamily: "NotoSansKR_400Regular", color: "#55605a" },
  typeRowDesc: { fontSize: 12, fontFamily: "NotoSansKR_400Regular", color: "#6b7872", marginTop: 2, lineHeight: 16 },
  typeRowPrice: { fontSize: 16, fontFamily: "NotoSansKR_700Bold", color: "#111715", marginLeft: 12 },
  noTypesWrap: { alignItems: "center", paddingVertical: 24, marginHorizontal: 16 },
  noTypesTxt: { fontSize: 14, fontFamily: "NotoSansKR_400Regular", color: "#6b7872" },
  buyBtn: {
    backgroundColor: "#111715", borderRadius: 12,
    paddingVertical: 16, alignItems: "center",
    marginHorizontal: 16, marginTop: 12, marginBottom: 8,
  },
  buyBtnTxt: { color: "#fff", fontSize: 16, fontFamily: "NotoSansKR_700Bold" },
});

const md = StyleSheet.create({
  header: {
    flexDirection: "row", justifyContent: "space-between", alignItems: "center",
    paddingHorizontal: 20, paddingTop: 20, paddingBottom: 16,
    backgroundColor: "#fff", borderBottomWidth: 1, borderBottomColor: "#f4f6f4",
  },
  headerTitle: { fontSize: 18, fontFamily: "NotoSansKR_700Bold", color: "#111715" },
  closeBtn: { padding: 6 },
  closeTxt: { fontSize: 18, fontFamily: "NotoSansKR_400Regular", color: "#6b7872" },
  instructorCard: {
    flexDirection: "row", gap: 16, backgroundColor: "#fff",
    borderRadius: 12, padding: 16, marginBottom: 20,
    shadowColor: "#000", shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.06, shadowRadius: 4, elevation: 2,
  },
  avatar: {
    width: 52, height: 52, borderRadius: 26,
    backgroundColor: "#111715", alignItems: "center", justifyContent: "center",
    flexShrink: 0,
  },
  avatarTxt: { fontSize: 22, fontFamily: "NotoSansKR_700Bold", color: "#fff" },
  instructorName: { fontSize: 16, fontFamily: "NotoSansKR_700Bold", color: "#111715" },
  instructorMeta: { fontSize: 13, fontFamily: "NotoSansKR_400Regular", color: "#55605a" },
  instructorBio: { fontSize: 13, fontFamily: "NotoSansKR_400Regular", color: "#55605a", lineHeight: 18, marginTop: 2 },
});
