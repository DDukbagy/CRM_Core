// 강사 찾기 탭: 단계별 매칭, 강사 목록, 상세 프로필에서 문의하기
import { useCallback, useRef, useState } from "react";
import { Ionicons } from "@expo/vector-icons";
import { View, Text, ScrollView, Pressable, TextInput, ActivityIndicator, Modal, StyleSheet } from "react-native";
import { appAlert } from "@/lib/alert";
import { useFocusEffect, useRouter } from "expo-router";
import { apiFetch } from "@/lib/api";
import type { InstructorPublicRead, UserRead } from "@/types/api";

const NAMED_FEE = 5_000;

const PURPOSES = [
  { label: "스윙 교정",    emoji: "golf-outline", specialty: "스윙 교정" },
  { label: "비거리 향상",  emoji: "trending-up-outline", specialty: "비거리 향상" },
  { label: "퍼팅 & 숏게임", emoji: "flag-outline", specialty: "퍼팅" },
  { label: "초보자 입문",  emoji: "leaf-outline", specialty: "초보자 맞춤" },
  { label: "코스 전략",    emoji: "map-outline", specialty: "코스 매니지먼트" },
  { label: "멘탈 관리",    emoji: "bulb-outline", specialty: "멘탈 코칭" },
];

const LOCATIONS = ["서울", "경기", "인천", "부산", "대구", "대전", "광주", "기타"];

type TabType = "recommend" | "search";

export default function MatchScreen() {
  const router = useRouter();
  const [tab, setTab] = useState<TabType>("recommend");

  const [instructors, setInstructors] = useState<InstructorPublicRead[]>([]);
  const [me, setMe]                   = useState<UserRead | null>(null);
  const [loading, setLoading]         = useState(true);
  const initialLoaded                 = useRef(false);

  // 단계별 매칭 wizard
  const [wizStep, setWizStep]           = useState(0);           // 0=purpose 1=location 2=results
  const [wizPurpose, setWizPurpose]     = useState<typeof PURPOSES[0] | null>(null);
  const [wizLocation, setWizLocation]   = useState<string | null>(null);

  // 강사 찾기 검색어
  const [searchText, setSearchText] = useState("");

  // 강사 상세 프로필 모달 → 문의하기
  const [profile, setProfile] = useState<InstructorPublicRead | null>(null);
  const [opening, setOpening] = useState(false);

  async function load() {
    try {
      const [meData, instrList] = await Promise.all([
        apiFetch<UserRead>("/users/me"),
        apiFetch<InstructorPublicRead[]>("/instructors/public"),
      ]);
      setMe(meData);
      setInstructors(instrList);
    } catch (e) {
      console.error("강사 정보 로딩 실패:", e);
    } finally {
      setLoading(false);
      initialLoaded.current = true;
    }
  }

  useFocusEffect(useCallback(() => {
    if (!initialLoaded.current) setLoading(true);
    load();
  }, []));

  // 필터링
  const wizResults = instructors.filter(i => {
    if (wizLocation && i.location !== wizLocation) return false;
    if (wizPurpose && !i.specialties.includes(wizPurpose.specialty)) return false;
    return true;
  });

  const searchList = instructors.filter(i =>
    searchText.trim() === "" ||
    i.display_name.toLowerCase().includes(searchText.toLowerCase()) ||
    i.username.toLowerCase().includes(searchText.toLowerCase())
  );

  // 문의하기: 강사와의 채팅방을 열고(이미 있으면 그 방) 채팅 탭으로 이동
  async function inquire(instructor: InstructorPublicRead) {
    setOpening(true);
    try {
      const room = await apiFetch<{ id: string }>("/chat/rooms", { method: "POST", body: { instructor_id: instructor.id } });
      setProfile(null);
      router.push({ pathname: "/(tabs)/chat", params: { room: room.id } } as any);
    } catch (e) {
      appAlert("오류", e instanceof Error ? e.message : "채팅방을 열지 못했습니다.");
    } finally {
      setOpening(false);
    }
  }

  function resetWizard() {
    setWizStep(0);
    setWizPurpose(null);
    setWizLocation(null);
  }

  if (loading) return <View style={s.center}><ActivityIndicator size="large" /></View>;

  return (
    <View style={{ flex: 1, backgroundColor: "#eef2ec" }}>

      {/* 탭 전환 */}
      <View style={s.tabBar}>
        <Pressable
          style={[s.tabBtn, tab === "recommend" && s.tabBtnActive]}
          onPress={() => setTab("recommend")}
        >
          <Text style={[s.tabTxt, tab === "recommend" && s.tabTxtActive]}>강사 매칭</Text>
        </Pressable>
        <Pressable
          style={[s.tabBtn, tab === "search" && s.tabBtnActive]}
          onPress={() => setTab("search")}
        >
          <Text style={[s.tabTxt, tab === "search" && s.tabTxtActive]}>강사 찾기</Text>
        </Pressable>
      </View>

      {tab === "recommend" ? (
        <WizardFlow
          step={wizStep}
          purpose={wizPurpose}
          location={wizLocation}
          results={wizResults}
          totalCount={instructors.length}
          me={me}
          onSelectPurpose={(p) => { setWizPurpose(p); setWizStep(1); }}
          onSelectLocation={(l) => { setWizLocation(l); setWizStep(2); }}
          onBack={() => setWizStep(s => Math.max(0, s - 1))}
          onReset={resetWizard}
          onSelect={setProfile}
        />
      ) : (
        <SearchTab
          instructors={searchList}
          searchText={searchText}
          onSearchChange={setSearchText}
          me={me}
          onSelect={setProfile}
        />
      )}

      {/* 강사 상세 프로필 */}
      <ProfileModal
        instructor={profile}
        isCurrentInstructor={!!profile && me?.manager_id === profile.id}
        opening={opening}
        onClose={() => setProfile(null)}
        onInquire={() => profile && inquire(profile)}
      />
    </View>
  );
}

// 단계별 매칭 (목적 → 지역 → 추천 강사)
function WizardFlow({
  step, purpose, location, results, totalCount, me,
  onSelectPurpose, onSelectLocation, onBack, onReset, onSelect,
}: {
  step: number;
  purpose: typeof PURPOSES[0] | null;
  location: string | null;
  results: InstructorPublicRead[];
  totalCount: number;
  me: UserRead | null;
  onSelectPurpose: (p: typeof PURPOSES[0]) => void;
  onSelectLocation: (l: string) => void;
  onBack: () => void;
  onReset: () => void;
  onSelect: (i: InstructorPublicRead) => void;
}) {
  if (step === 0) {
    return (
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={wz.container}>
        <Text style={wz.stepHint}>STEP 1 / 2</Text>
        <Text style={wz.title}>어떤 레슨을 받고{"\n"}싶으신가요?</Text>
        <Text style={wz.subtitle}>목적에 맞는 강사를 추천해 드립니다</Text>
        <View style={wz.purposeGrid}>
          {PURPOSES.map(p => (
            <Pressable key={p.label} style={wz.purposeCard} onPress={() => onSelectPurpose(p)}>
              <Ionicons name={p.emoji as any} color="#55605a" style={wz.purposeEmoji} />
              <Text style={wz.purposeLabel}>{p.label}</Text>
            </Pressable>
          ))}
        </View>
        <View style={{ height: 40 }} />
      </ScrollView>
    );
  }

  if (step === 1) {
    return (
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={wz.container}>
        <Pressable style={wz.backRow} onPress={onBack}>
          <Text style={wz.backTxt}>← 이전</Text>
        </Pressable>
        <Text style={wz.stepHint}>STEP 2 / 2</Text>
        <Text style={wz.title}>어디서 레슨을 받고{"\n"}싶으신가요?</Text>
        {purpose && (
          <View style={wz.selectedChip}>
            <Text style={wz.selectedChipTxt}>{purpose.label}</Text>
          </View>
        )}
        <View style={wz.locationGrid}>
          {LOCATIONS.map(loc => (
            <Pressable
              key={loc}
              style={[wz.locationCard, location === loc && wz.locationCardActive]}
              onPress={() => onSelectLocation(loc)}
            >
              <Text style={[wz.locationTxt, location === loc && wz.locationTxtActive]}>
                {loc}
              </Text>
            </Pressable>
          ))}
        </View>
        <View style={{ height: 40 }} />
      </ScrollView>
    );
  }

  // Step 2 = results
  return (
    <ScrollView showsVerticalScrollIndicator={false}>
      <View style={wz.resultsHeader}>
        <Pressable onPress={onBack}>
          <Text style={wz.backTxt}>← 이전</Text>
        </Pressable>
        <View style={wz.filterSummary}>
          {purpose && <View style={wz.filterChip}><Text style={wz.filterChipTxt}>{purpose.label}</Text></View>}
          {location && <View style={wz.filterChip}><Text style={wz.filterChipTxt}>{location}</Text></View>}
        </View>
        <Pressable onPress={onReset}>
          <Text style={wz.resetTxt}>초기화</Text>
        </Pressable>
      </View>

      <Text style={wz.resultCount}>
        {results.length > 0
          ? `추천 강사 ${results.length}명`
          : totalCount > 0 ? "조건에 맞는 강사가 없어요" : "등록된 강사가 없습니다"}
      </Text>

      {results.length === 0 ? (
        <View style={wz.emptyBox}>
          <Ionicons name="search-outline" color="#6b7872" style={wz.emptyEmoji} />
          <Text style={wz.emptyTitle}>조건에 맞는 강사가 없어요</Text>
          <Text style={wz.emptySub}>다른 지역이나 목적으로 다시 찾아보세요</Text>
          <Pressable style={wz.emptyBtn} onPress={onReset}>
            <Text style={wz.emptyBtnTxt}>처음부터 다시</Text>
          </Pressable>
        </View>
      ) : (
        results.map(i => (
          <InstructorCard
            key={i.id}
            instructor={i}
            isCurrentInstructor={me?.manager_id === i.id}
            onPress={() => onSelect(i)}
          />
        ))
      )}
      <View style={{ height: 40 }} />
    </ScrollView>
  );
}

// 강사 찾기 탭
function SearchTab({
  instructors, searchText, onSearchChange, me, onSelect,
}: {
  instructors: InstructorPublicRead[];
  searchText: string;
  onSearchChange: (v: string) => void;
  me: UserRead | null;
  onSelect: (i: InstructorPublicRead) => void;
}) {
  return (
    <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
      <View style={se.searchBox}>
        <Ionicons name="search-outline" color="#6b7872" style={se.searchIcon} />
        <TextInput
          style={se.searchInput}
          value={searchText}
          onChangeText={onSearchChange}
          placeholder="강사 이름으로 검색"
          placeholderTextColor="#6b7872"
          returnKeyType="search"
        />
        {searchText.length > 0 && (
          <Pressable onPress={() => onSearchChange("")}>
            <Text style={se.clearBtn}>✕</Text>
          </Pressable>
        )}
      </View>

      <Text style={se.resultCount}>
        {searchText ? `"${searchText}" 검색 결과 ${instructors.length}명` : `전체 강사 ${instructors.length}명`}
      </Text>

      {instructors.length === 0 ? (
        <Text style={s.empty}>
          {searchText ? `"${searchText}"에 해당하는 강사가 없습니다.` : "등록된 강사가 없습니다."}
        </Text>
      ) : (
        instructors.map(i => (
          <InstructorCard
            key={i.id}
            instructor={i}
            isCurrentInstructor={me?.manager_id === i.id}
            onPress={() => onSelect(i)}
          />
        ))
      )}
      <View style={{ height: 40 }} />
    </ScrollView>
  );
}

// 강사 카드
function InstructorCard({
  instructor, isCurrentInstructor, onPress,
}: {
  instructor: InstructorPublicRead;
  isCurrentInstructor: boolean;
  onPress: () => void;
}) {
  const isNamed = instructor.instructor_tier === "NAMED";

  // 카드를 누르면 상세 프로필(문의하기)
  return (
    <Pressable style={[c.card, isCurrentInstructor && c.currentCard]} onPress={onPress}>
      <View style={c.top}>
        <View style={[c.avatar, isNamed && c.namedAvatar]}>
          <Text style={[c.avatarTxt, isNamed && c.namedAvatarTxt]}>
            {instructor.display_name.charAt(0)}
          </Text>
        </View>
        <View style={{ flex: 1 }}>
          <View style={c.nameRow}>
            <Text style={c.name}>{instructor.display_name}</Text>
            <View style={[c.tierBadge, isNamed && c.namedBadge]}>
              <Text style={[c.tierTxt, isNamed && c.namedTxt]}>
                {isNamed ? "Named" : "Normal"}
              </Text>
            </View>
          </View>
          <Text style={c.username}>@{instructor.username}</Text>
          {instructor.location && (
            <Text style={c.location}>{instructor.location}</Text>
          )}
        </View>
      </View>

      {instructor.bio ? (
        <Text style={c.bio} numberOfLines={2}>{instructor.bio}</Text>
      ) : null}

      {instructor.specialties.length > 0 && (
        <View style={c.tagsRow}>
          {instructor.specialties.map(sp => (
            <View key={sp} style={c.tag}>
              <Text style={c.tagTxt}>{sp}</Text>
            </View>
          ))}
        </View>
      )}

      <View style={c.bottom}>
        <View>
          <Text style={c.feeLabel}>매칭 수수료</Text>
          <Text style={[c.feeValue, isNamed && c.namedFee]}>
            {isNamed ? `${NAMED_FEE.toLocaleString()}원` : "무료"}
          </Text>
        </View>

        {isCurrentInstructor ? (
          <View style={c.currentBadge}>
            <Text style={c.currentBadgeTxt}>담당 강사</Text>
          </View>
        ) : (
          <Text style={c.detailHint}>자세히 보기 ›</Text>
        )}
      </View>
    </Pressable>
  );
}

// 강사 상세 프로필 모달 (하단 "문의하기" → 채팅방)
function ProfileModal({
  instructor, isCurrentInstructor, opening, onClose, onInquire,
}: {
  instructor: InstructorPublicRead | null;
  isCurrentInstructor: boolean;
  opening: boolean;
  onClose: () => void;
  onInquire: () => void;
}) {
  if (!instructor) return null;
  const isNamed = instructor.instructor_tier === "NAMED";

  return (
    <Modal visible animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <View style={m.container}>
        <View style={m.header}>
          <Text style={m.title}>강사 프로필</Text>
          <Pressable onPress={onClose} style={m.closeBtn}>
            <Text style={m.closeTxt}>✕</Text>
          </Pressable>
        </View>

        <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 24 }}>
          <View style={m.instrCard}>
            <View style={[m.avatar, isNamed && m.namedAvatar]}>
              <Text style={[m.avatarTxt, isNamed && m.namedAvatarTxt]}>
                {instructor.display_name.charAt(0)}
              </Text>
            </View>
            <View style={[m.tierBadge, isNamed && m.namedBadge]}>
              <Text style={[m.tierTxt, isNamed && m.namedTxt]}>
                {isNamed ? "Named" : "Normal"}
              </Text>
            </View>
            <Text style={m.instrName}>{instructor.display_name}</Text>
            <Text style={m.instrSub}>@{instructor.username}</Text>
            {instructor.location && <Text style={m.instrSub}>{instructor.location}</Text>}
            {isCurrentInstructor && (
              <View style={[c.currentBadge, { marginTop: 8 }]}><Text style={c.currentBadgeTxt}>담당 강사</Text></View>
            )}
          </View>

          <View style={pf.section}>
            <ProfileRow label="경력" value={instructor.career_years ? `${instructor.career_years}년` : "-"} />
            <ProfileRow label="자격증" value={instructor.certifications || "-"} />
          </View>

          {instructor.specialties.length > 0 && (
            <View style={pf.section}>
              <Text style={pf.sectionTitle}>전문 분야</Text>
              <View style={c.tagsRow}>
                {instructor.specialties.map(sp => (
                  <View key={sp} style={c.tag}><Text style={c.tagTxt}>{sp}</Text></View>
                ))}
              </View>
            </View>
          )}

          <View style={pf.section}>
            <Text style={pf.sectionTitle}>소개</Text>
            <Text style={pf.bio}>{instructor.bio || "등록된 소개가 없습니다."}</Text>
          </View>
        </ScrollView>

        {/* 하단 고정: 문의하기 */}
        <View style={pf.footer}>
          <Pressable style={[pf.inquireBtn, opening && { opacity: 0.6 }]} onPress={onInquire} disabled={opening}>
            <Text style={pf.inquireTxt}>{opening ? "채팅방 여는 중..." : "문의하기"}</Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}

function ProfileRow({ label, value }: { label: string; value: string }) {
  return (
    <View style={pf.row}>
      <Text style={pf.rowLabel}>{label}</Text>
      <Text style={pf.rowValue}>{value}</Text>
    </View>
  );
}

const pf = StyleSheet.create({
  section:      { marginHorizontal: 20, marginTop: 16, backgroundColor: "#fff", borderRadius: 12, padding: 16, borderWidth: 1, borderColor: "#f4f6f4" },
  sectionTitle: { fontSize: 13, fontFamily: "NotoSansKR_700Bold", color: "#55605a", marginBottom: 10 },
  row:          { flexDirection: "row", justifyContent: "space-between", paddingVertical: 6 },
  rowLabel:     { fontSize: 14, fontFamily: "NotoSansKR_400Regular", color: "#55605a" },
  rowValue:     { fontSize: 14, color: "#111715", fontFamily: "NotoSansKR_500Medium", flexShrink: 1, textAlign: "right", marginLeft: 12 },
  bio:          { fontSize: 14, fontFamily: "NotoSansKR_400Regular", color: "#55605a", lineHeight: 21 },
  footer:       { padding: 16, paddingBottom: 28, borderTopWidth: 1, borderTopColor: "#f4f6f4", backgroundColor: "#fff" },
  inquireBtn:   { backgroundColor: "#111715", borderRadius: 12, paddingVertical: 16, alignItems: "center" },
  inquireTxt:   { color: "#fff", fontSize: 16, fontFamily: "NotoSansKR_700Bold" },
});

// 스타일
const s = StyleSheet.create({
  center:       { flex: 1, alignItems: "center", justifyContent: "center" },
  statusBanner: {
    marginHorizontal: 16, marginTop: 8, backgroundColor: "#fff", borderRadius: 12,
    borderLeftWidth: 4, padding: 16,
    flexDirection: "row", alignItems: "center",
    shadowColor: "#000", shadowOpacity: 0.06, shadowRadius: 8, elevation: 2,
  },
  statusLabel:  { fontSize: 15, fontFamily: "NotoSansKR_700Bold", color: "#111715", marginBottom: 2 },
  statusSub:    { fontSize: 13, fontFamily: "NotoSansKR_400Regular", color: "#55605a" },
  statusNote:   { fontSize: 12, fontFamily: "NotoSansKR_400Regular", color: "#6b7872", marginTop: 4, fontStyle: "italic" },
  cancelBtn:    { paddingHorizontal: 12, paddingVertical: 6, backgroundColor: "#fde8e6", borderRadius: 8 },
  cancelBtnTxt: { fontSize: 13, color: "#a32116", fontFamily: "NotoSansKR_500Medium" },
  tabBar:       { flexDirection: "row", margin: 16, marginTop: 12, backgroundColor: "#f4f6f4", borderRadius: 12, padding: 4 },
  tabBtn:       { flex: 1, paddingVertical: 8, borderRadius: 8, alignItems: "center" },
  tabBtnActive: { backgroundColor: "#fff", shadowColor: "#000", shadowOpacity: 0.08, shadowRadius: 4, elevation: 2 },
  tabTxt:       { fontSize: 14, fontFamily: "NotoSansKR_500Medium", color: "#6b7872" },
  tabTxtActive: { color: "#111715" },
  empty:        { textAlign: "center", color: "#6b7872", fontSize: 14, fontFamily: "NotoSansKR_400Regular", marginTop: 40 },
});

// wizard styles
const wz = StyleSheet.create({
  container:   { padding: 20 },
  backRow:     { marginBottom: 8 },
  backTxt:     { fontSize: 14, color: "#55605a", fontFamily: "NotoSansKR_500Medium" },
  stepHint:    { fontSize: 12, color: "#6b7872", fontFamily: "NotoSansKR_700Bold", marginBottom: 8, letterSpacing: 1 },
  title:       { fontSize: 24, fontFamily: "NotoSansKR_700Bold", color: "#111715", lineHeight: 34, marginBottom: 6 },
  subtitle:    { fontSize: 14, fontFamily: "NotoSansKR_400Regular", color: "#55605a", marginBottom: 24 },
  purposeGrid: { flexDirection: "row", flexWrap: "wrap", gap: 12 },
  purposeCard: {
    width: "47%", backgroundColor: "#fff", borderRadius: 16,
    padding: 20, alignItems: "center",
    shadowColor: "#000", shadowOpacity: 0.05, shadowRadius: 8, elevation: 2,
    borderWidth: 1, borderColor: "#f4f6f4",
  },
  purposeEmoji: { fontSize: 32, fontFamily: "NotoSansKR_400Regular", marginBottom: 10 },
  purposeLabel: { fontSize: 14, fontFamily: "NotoSansKR_700Bold", color: "#111715", textAlign: "center" },
  selectedChip: {
    alignSelf: "flex-start", backgroundColor: "#f4f6f4",
    borderRadius: 10, paddingHorizontal: 16, paddingVertical: 6, marginBottom: 20,
  },
  selectedChipTxt: { fontSize: 13, fontFamily: "NotoSansKR_500Medium", color: "#55605a" },
  locationGrid:    { flexDirection: "row", flexWrap: "wrap", gap: 10, marginTop: 4 },
  locationCard:    {
    width: "22%", minWidth: 72, backgroundColor: "#fff",
    borderRadius: 12, paddingVertical: 16, alignItems: "center",
    borderWidth: 1.5, borderColor: "#dde2de",
    shadowColor: "#000", shadowOpacity: 0.04, shadowRadius: 4, elevation: 1,
  },
  locationCardActive: { backgroundColor: "#111715", borderColor: "#111715" },
  locationTxt:        { fontSize: 14, fontFamily: "NotoSansKR_500Medium", color: "#55605a" },
  locationTxtActive:  { color: "#fff" },
  resultsHeader:  {
    flexDirection: "row", alignItems: "center",
    paddingHorizontal: 16, paddingVertical: 12, gap: 8,
  },
  filterSummary:  { flex: 1, flexDirection: "row", gap: 6, flexWrap: "wrap" },
  filterChip:     { backgroundColor: "#f4f6f4", borderRadius: 10, paddingHorizontal: 10, paddingVertical: 4 },
  filterChipTxt:  { fontSize: 12, fontFamily: "NotoSansKR_500Medium", color: "#55605a" },
  resetTxt:       { fontSize: 12, fontFamily: "NotoSansKR_400Regular", color: "#6b7872" },
  resultCount:    { fontSize: 13, fontFamily: "NotoSansKR_500Medium", color: "#55605a", paddingHorizontal: 16, marginBottom: 4 },
  emptyBox:       { alignItems: "center", paddingVertical: 60, paddingHorizontal: 24 },
  emptyEmoji:     { fontSize: 48, fontFamily: "NotoSansKR_400Regular", marginBottom: 16 },
  emptyTitle:     { fontSize: 16, fontFamily: "NotoSansKR_700Bold", color: "#55605a", marginBottom: 6 },
  emptySub:       { fontSize: 13, fontFamily: "NotoSansKR_400Regular", color: "#6b7872", textAlign: "center", marginBottom: 24 },
  emptyBtn:       { backgroundColor: "#111715", paddingHorizontal: 24, paddingVertical: 12, borderRadius: 10 },
  emptyBtnTxt:    { color: "#fff", fontFamily: "NotoSansKR_700Bold" },
});

const se = StyleSheet.create({
  searchBox:   { flexDirection: "row", alignItems: "center", margin: 16, backgroundColor: "#fff", borderRadius: 12, paddingHorizontal: 16, paddingVertical: 10, borderWidth: 1, borderColor: "#dde2de" },
  searchIcon:  { fontSize: 16, fontFamily: "NotoSansKR_400Regular", marginRight: 8 },
  searchInput: { flex: 1, fontSize: 15, fontFamily: "NotoSansKR_400Regular", color: "#111715" },
  clearBtn:    { fontSize: 14, fontFamily: "NotoSansKR_400Regular", color: "#6b7872", paddingLeft: 8 },
  resultCount: { fontSize: 13, color: "#55605a", fontFamily: "NotoSansKR_500Medium", paddingHorizontal: 16, marginBottom: 4 },
});

const c = StyleSheet.create({
  detailHint:   { fontSize: 13, color: "#111715", fontFamily: "NotoSansKR_500Medium" },
  card:         { marginHorizontal: 16, marginVertical: 6, backgroundColor: "#fff", borderRadius: 16, padding: 16, shadowColor: "#000", shadowOpacity: 0.05, shadowRadius: 8, elevation: 2 },
  currentCard:  { borderWidth: 2, borderColor: "#111715" },
  top:          { flexDirection: "row", alignItems: "flex-start", marginBottom: 10 },
  avatar:       { width: 48, height: 48, borderRadius: 24, backgroundColor: "#f4f6f4", alignItems: "center", justifyContent: "center", marginRight: 12 },
  namedAvatar:  { backgroundColor: "#111715" },
  avatarTxt:    { fontSize: 20, fontFamily: "NotoSansKR_700Bold", color: "#55605a" },
  namedAvatarTxt: { color: "#fff" },
  nameRow:      { flexDirection: "row", alignItems: "center", gap: 6, flexWrap: "wrap" },
  name:         { fontSize: 16, fontFamily: "NotoSansKR_700Bold", color: "#111715" },
  username:     { fontSize: 12, fontFamily: "NotoSansKR_400Regular", color: "#6b7872", marginTop: 1 },
  location:     { fontSize: 12, fontFamily: "NotoSansKR_400Regular", color: "#55605a", marginTop: 2 },
  tierBadge:    { paddingHorizontal: 8, paddingVertical: 2, backgroundColor: "#f4f6f4", borderRadius: 10 },
  namedBadge:   { backgroundColor: "#111715" },
  tierTxt:      { fontSize: 11, fontFamily: "NotoSansKR_700Bold", color: "#55605a" },
  namedTxt:     { color: "#fff" },
  bio:          { fontSize: 13, fontFamily: "NotoSansKR_400Regular", color: "#55605a", lineHeight: 18, marginBottom: 8 },
  tagsRow:      { flexDirection: "row", flexWrap: "wrap", gap: 6, marginBottom: 10 },
  tag:          { backgroundColor: "#eef1ee", paddingHorizontal: 10, paddingVertical: 4, borderRadius: 10 },
  tagTxt:       { fontSize: 11, color: "#55605a", fontFamily: "NotoSansKR_500Medium" },
  bottom:       { flexDirection: "row", justifyContent: "space-between", alignItems: "flex-end", marginTop: 4 },
  feeLabel:     { fontSize: 11, fontFamily: "NotoSansKR_400Regular", color: "#6b7872", marginBottom: 2 },
  feeValue:     { fontSize: 15, fontFamily: "NotoSansKR_700Bold", color: "#111715" },
  namedFee:     { color: "#a32116" },
  btnRow:       { flexDirection: "row", gap: 8 },
  consultBtn:   { paddingHorizontal: 12, paddingVertical: 8, borderRadius: 10, borderWidth: 1.5, borderColor: "#55605a" },
  consultBtnTxt: { color: "#55605a", fontFamily: "NotoSansKR_700Bold", fontSize: 12 },
  matchBtn:     { backgroundColor: "#111715", paddingHorizontal: 16, paddingVertical: 8, borderRadius: 10 },
  matchBtnTxt:  { color: "#fff", fontFamily: "NotoSansKR_700Bold", fontSize: 12 },
  btnDisabled:  { backgroundColor: "#dde2de", borderColor: "#dde2de" },
  btnTxtDisabled: { color: "#6b7872" },
  currentBadge: { backgroundColor: "#eef1ee", paddingHorizontal: 12, paddingVertical: 8, borderRadius: 10 },
  currentBadgeTxt: { color: "#111715", fontFamily: "NotoSansKR_700Bold", fontSize: 13 },
});

const m = StyleSheet.create({
  container:  { flex: 1, backgroundColor: "#fff", padding: 24 },
  header:     { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 24 },
  title:      { fontSize: 20, fontFamily: "NotoSansKR_700Bold", color: "#111715" },
  closeBtn:   { padding: 4 },
  closeTxt:   { fontSize: 18, fontFamily: "NotoSansKR_400Regular", color: "#6b7872" },
  instrCard:  { alignItems: "center", paddingVertical: 20, marginBottom: 20 },
  avatar:     { width: 64, height: 64, borderRadius: 32, backgroundColor: "#f4f6f4", alignItems: "center", justifyContent: "center", marginBottom: 8 },
  namedAvatar:    { backgroundColor: "#111715" },
  avatarTxt:      { fontSize: 24, fontFamily: "NotoSansKR_700Bold", color: "#55605a" },
  namedAvatarTxt: { color: "#fff" },
  instrName:  { fontSize: 22, fontFamily: "NotoSansKR_700Bold", color: "#111715", marginTop: 6 },
  instrSub:   { fontSize: 13, fontFamily: "NotoSansKR_400Regular", color: "#6b7872", marginTop: 2 },
  tierBadge:  { paddingHorizontal: 12, paddingVertical: 4, backgroundColor: "#f4f6f4", borderRadius: 10 },
  namedBadge: { backgroundColor: "#111715" },
  tierTxt:    { fontSize: 11, fontFamily: "NotoSansKR_700Bold", color: "#55605a" },
  namedTxt:   { color: "#fff" },
  feeBox:     { backgroundColor: "#ffefd9", borderRadius: 12, padding: 16, marginBottom: 20, alignItems: "center" },
  freeBox:    { backgroundColor: "#eef1ee" },
  consultBox: { backgroundColor: "#f4f6f4" },
  feeLabel:   { fontSize: 11, fontFamily: "NotoSansKR_400Regular", color: "#6b7872", marginBottom: 4 },
  feeAmount:  { fontSize: 24, fontFamily: "NotoSansKR_700Bold", color: "#a32116", marginBottom: 4 },
  feeNote:    { fontSize: 11, fontFamily: "NotoSansKR_400Regular", color: "#6b7872", textAlign: "center", lineHeight: 16 },
  freeTxt:    { fontSize: 18, fontFamily: "NotoSansKR_700Bold", color: "#111715", marginBottom: 4 },
  consultTitle: { fontSize: 18, fontFamily: "NotoSansKR_700Bold", color: "#55605a", marginBottom: 8 },
  label:      { fontSize: 13, fontFamily: "NotoSansKR_500Medium", color: "#55605a", marginBottom: 8 },
  input:      { borderWidth: 1, borderColor: "#cdd3cf", borderRadius: 10, padding: 12, fontSize: 14, fontFamily: "NotoSansKR_400Regular", height: 90, textAlignVertical: "top", marginBottom: 24 },
  btns:       { flexDirection: "row", gap: 12 },
  cancelBtn:  { flex: 1, padding: 16, borderRadius: 10, borderWidth: 1, borderColor: "#cdd3cf" },
  cancelTxt:  { textAlign: "center", color: "#55605a", fontFamily: "NotoSansKR_500Medium" },
  submitBtn:  { flex: 1, padding: 16, backgroundColor: "#111715", borderRadius: 10 },
  consultSubmitBtn: { backgroundColor: "#55605a" },
  submitTxt:  { textAlign: "center", color: "#fff", fontFamily: "NotoSansKR_700Bold" },
});
