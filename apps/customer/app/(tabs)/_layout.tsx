// 하단 탭 구성과 커스텀 탭 바
import { Tabs, useRouter } from "expo-router";
import { useRef, useState, useEffect } from "react";
import { View, Text, Pressable, Animated, StyleSheet, Dimensions, Platform } from "react-native";
import { appAlert } from "@/lib/alert";
import { Ionicons } from "@expo/vector-icons";
import { supabase } from "@/lib/supabase";
import { unregisterPushToken } from "@/lib/push";
import { apiFetch } from "@/lib/api";
import type { BottomTabBarProps } from "@react-navigation/bottom-tabs";
import type { UserRead } from "@/types/api";

const SCREEN_W = Dimensions.get("window").width;
const DRAWER_W = Math.min(SCREEN_W * 0.72, 280);
const TAB_H = 72;
const CENTER_SIZE = 58;
const CENTER_LIFT = 18; // how much the center button floats above the bar top

type TabDef = {
  name: string;
  label: string;
  icon: string;
  activeIcon: string;
  center?: boolean;
};

const TABS: TabDef[] = [
  { name: "chat",     label: "채팅",   icon: "chatbubble-ellipses-outline", activeIcon: "chatbubble-ellipses" },
  { name: "posts",    label: "게시글", icon: "newspaper-outline",           activeIcon: "newspaper"           },
  { name: "index",    label: "홈",     icon: "home-outline",                activeIcon: "home",   center: true },
  { name: "schedule", label: "달력",   icon: "calendar-outline",            activeIcon: "calendar"            },
  { name: "notes",    label: "레슨노트", icon: "document-text-outline",     activeIcon: "document-text"       },
];

// 커스텀 탭 바
function CustomTabBar({ state, navigation }: BottomTabBarProps) {
  return (
    <View style={tb.container}>
      <View style={tb.bar}>
        {TABS.map((tab) => {
          const route = state.routes.find((r) => r.name === tab.name);
          const isFocused = route ? state.index === state.routes.indexOf(route) : false;
          const color = isFocused ? "#111715" : "#6b7872";

          const onPress = () => {
            if (!route) return;
            const event = navigation.emit({ type: "tabPress", target: route.key, canPreventDefault: true });
            if (!isFocused && !event.defaultPrevented) {
              navigation.navigate(tab.name as never);
            }
          };

          if (tab.center) {
            return (
              <View key={tab.name} style={tb.centerWrap}>
                <Pressable onPress={onPress} style={[tb.centerBtn, isFocused && tb.centerBtnActive]}>
                  <Ionicons
                    name={(isFocused ? tab.activeIcon : tab.icon) as any}
                    size={26}
                    color="#fff"
                  />
                </Pressable>
                <Text style={[tb.label, { color }]}>{tab.label}</Text>
              </View>
            );
          }

          return (
            <Pressable key={tab.name} onPress={onPress} style={tb.item}>
              <Ionicons
                name={(isFocused ? tab.activeIcon : tab.icon) as any}
                size={22}
                color={color}
              />
              <Text style={[tb.label, { color }]}>{tab.label}</Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

// 탭 레이아웃
export default function TabsLayout() {
  const router = useRouter();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const drawerAnim = useRef(new Animated.Value(-DRAWER_W)).current;
  const [me, setMe] = useState<UserRead | null>(null);

  useEffect(() => {
    apiFetch<UserRead>("/users/me").then(setMe).catch(() => {});
  }, []);

  const openDrawer = () => {
    setDrawerOpen(true);
    Animated.timing(drawerAnim, { toValue: 0, duration: 240, useNativeDriver: true }).start();
    // 드로어 열 때 최신 정보 갱신
    apiFetch<UserRead>("/users/me").then(setMe).catch(() => {});
  };

  const closeDrawer = () => {
    Animated.timing(drawerAnim, { toValue: -DRAWER_W, duration: 200, useNativeDriver: true })
      .start(() => setDrawerOpen(false));
  };

  const DRAWER_ITEMS = [
    { label: "강사 찾기", icon: "search-outline" as const, route: "/(tabs)/match"  },
    { label: "수강권",    icon: "card-outline"   as const, route: "/(tabs)/passes" },
    { label: "스토어",    icon: "bag-outline"    as const, route: "/(tabs)/store"  },
  ];

  async function handleLogout() {
    const doLogout = async () => {
      await unregisterPushToken();
      await supabase.auth.signOut();
    };
    if (Platform.OS === "web") {
      if (!window.confirm("로그아웃하면 다시 들어올 때 이메일 인증이 필요합니다. 로그아웃할까요?")) return;
      await doLogout();
    } else {
      appAlert("로그아웃", "로그아웃하면 다시 들어올 때 이메일 인증이 필요합니다. 로그아웃할까요?", [
        { text: "취소", style: "cancel" },
        { text: "로그아웃", style: "destructive", onPress: doLogout },
      ]);
    }
  }

  return (
    <View style={{ flex: 1 }}>
      <Tabs
        tabBar={(props) => <CustomTabBar {...props} />}
        screenOptions={{
          headerTitleAlign: "center",
          headerShadowVisible: false,
          headerStyle: { backgroundColor: "#fff" },
          headerLeft: () => (
            <Pressable onPress={openDrawer} style={{ marginLeft: 16, padding: 4 }}>
              <Ionicons name="menu-outline" size={26} color="#111715" />
            </Pressable>
          ),
        }}
      >
        <Tabs.Screen name="index"    options={{ title: "홈" }} />
        <Tabs.Screen name="chat"     options={{ title: "채팅" }} />
        <Tabs.Screen name="posts"    options={{ title: "게시글" }} />
        <Tabs.Screen name="store"    options={{ href: null, title: "스토어" }} />
        <Tabs.Screen name="schedule" options={{ title: "달력" }} />
        <Tabs.Screen name="notes"    options={{ title: "레슨노트" }} />
        <Tabs.Screen name="match"    options={{ href: null, title: "강사 찾기" }} />
        <Tabs.Screen name="passes"   options={{ href: null, title: "수강권" }} />
        <Tabs.Screen name="profile"  options={{ href: null, title: "내 정보" }} />
        <Tabs.Screen name="bookings" options={{ href: null }} />
      </Tabs>

      {/* Side Drawer */}
      {drawerOpen && (
        <View style={StyleSheet.absoluteFill} pointerEvents="box-none">
          <Pressable style={dr.backdrop} onPress={closeDrawer} />
          <Animated.View style={[dr.panel, { transform: [{ translateX: drawerAnim }] }]}>
            <View style={dr.header}>
              <Text style={dr.headerTitle}>메뉴</Text>
              <Pressable onPress={closeDrawer} style={{ padding: 4 }}>
                <Ionicons name="close" size={22} color="#55605a" />
              </Pressable>
            </View>

            <View style={{ flex: 1 }}>
              {DRAWER_ITEMS.map((item) => (
                <Pressable
                  key={item.label}
                  style={dr.item}
                  onPress={() => {
                    closeDrawer();
                    setTimeout(() => router.push(item.route as any), 220);
                  }}
                >
                  <View style={dr.itemIconWrap}>
                    <Ionicons name={item.icon} size={20} color="#111715" />
                  </View>
                  <Text style={dr.itemLabel}>{item.label}</Text>
                  <Ionicons name="chevron-forward" size={16} color="#cdd3cf" />
                </Pressable>
              ))}
            </View>

            {/* 하단 고정: 프로필 + 로그아웃 */}
            <View style={dr.bottom}>
              <Pressable
                style={dr.profileRow}
                onPress={() => {
                  closeDrawer();
                  setTimeout(() => router.push("/(tabs)/profile" as any), 220);
                }}
              >
                <View style={dr.profileAvatar}>
                  <Text style={dr.profileInitial}>
                    {me?.display_name ? me.display_name.charAt(0).toUpperCase() : "?"}
                  </Text>
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={dr.profileName} numberOfLines={1}>
                    {me?.display_name ?? "내 프로필"}
                  </Text>
                  <Text style={dr.profileSub}>프로필 수정</Text>
                </View>
                <Ionicons name="chevron-forward" size={16} color="#cdd3cf" />
              </Pressable>
              <Pressable style={dr.logoutItem} onPress={handleLogout}>
                <Ionicons name="log-out-outline" size={20} color="#a32116" />
                <Text style={dr.logoutLabel}>로그아웃</Text>
              </Pressable>
            </View>
          </Animated.View>
        </View>
      )}
    </View>
  );
}

// 스타일
const tb = StyleSheet.create({
  container: {
    backgroundColor: "#fff",
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: "#dde2de",
    overflow: "visible",
  },
  bar: {
    flexDirection: "row",
    height: TAB_H,
    alignItems: "flex-end",
    paddingBottom: 20,
    paddingHorizontal: 24,
    overflow: "visible",
  },
  item: {
    flex: 1,
    alignItems: "center",
    gap: 4,
    paddingBottom: 2,
  },
  label: { fontSize: 11, fontFamily: "NotoSansKR_500Medium" },
  centerWrap: {
    flex: 1,
    alignItems: "center",
    justifyContent: "flex-end",
    paddingBottom: 2,
    overflow: "visible",
  },
  centerBtn: {
    width: CENTER_SIZE,
    height: CENTER_SIZE,
    borderRadius: CENTER_SIZE / 2,
    backgroundColor: "#111715",
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 4,
    marginTop: -(CENTER_LIFT),
    shadowColor: "#111715",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.4,
    shadowRadius: 8,
    elevation: 10,
  },
  centerBtnActive: { backgroundColor: "#111715" },
});


const dr = StyleSheet.create({
  backdrop: {
    position: "absolute",
    top: 0, left: 0, right: 0, bottom: 0,
    backgroundColor: "rgba(0,0,0,0.45)",
  },
  panel: {
    position: "absolute",
    top: 0, left: 0, bottom: 0,
    width: DRAWER_W,
    backgroundColor: "#fff",
    paddingTop: 56,
    shadowColor: "#000",
    shadowOffset: { width: 4, height: 0 },
    shadowOpacity: 0.15,
    shadowRadius: 12,
    elevation: 20,
  },
  header: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingHorizontal: 20,
    paddingBottom: 16,
    borderBottomWidth: 1,
    borderBottomColor: "#f4f6f4",
    marginBottom: 8,
  },
  headerTitle: { fontSize: 18, fontFamily: "NotoSansKR_700Bold", color: "#111715" },
  item: {
    flexDirection: "row",
    alignItems: "center",
    gap: 16,
    paddingHorizontal: 20,
    paddingVertical: 16,
    borderBottomWidth: 1,
    borderBottomColor: "#eef2ec",
  },
  itemIconWrap: {
    width: 36,
    height: 36,
    borderRadius: 10,
    backgroundColor: "#eef1ee",
    alignItems: "center",
    justifyContent: "center",
  },
  itemLabel: { flex: 1, fontSize: 15, color: "#111715", fontFamily: "NotoSansKR_500Medium" },
  bottom: {
    borderTopWidth: 1,
    borderTopColor: "#f4f6f4",
    paddingBottom: 32,
    paddingTop: 4,
  },
  profileRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 20,
    paddingVertical: 16,
  },
  profileAvatar: {
    width: 40,
    height: 40,
    borderRadius: 10,
    backgroundColor: "#111715",
    alignItems: "center",
    justifyContent: "center",
  },
  profileInitial: { fontSize: 18, fontFamily: "NotoSansKR_700Bold", color: "#fff" },
  profileName: { fontSize: 15, fontFamily: "NotoSansKR_700Bold", color: "#111715" },
  profileSub: { fontSize: 12, fontFamily: "NotoSansKR_400Regular", color: "#6b7872", marginTop: 1 },
  logoutItem: {
    flexDirection: "row",
    alignItems: "center",
    gap: 16,
    paddingHorizontal: 20,
    paddingVertical: 16,
  },
  logoutLabel: { fontSize: 15, color: "#a32116", fontFamily: "NotoSansKR_500Medium" },
});
