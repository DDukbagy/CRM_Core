// 하단 탭 구성: 처리함·스케줄·고객·채팅·더보기. 글쓰기·레슨노트·매출·내 정보는 더보기에서 들어간다
import { Tabs } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { Pressable } from "react-native";
import { useCustomerRegister } from "@/lib/customerRegisterContext";

export default function TabsLayout() {
  const { openModal } = useCustomerRegister();

  return (
    <Tabs screenOptions={{ headerTitleAlign: "center", tabBarActiveTintColor: "#111715", tabBarStyle: { height: 72, paddingBottom: 12 } }}>
      <Tabs.Screen
        name="index"
        options={{ title: "처리함", headerShown: false, tabBarIcon: ({ color, size }) => <Ionicons name="home-outline" size={size} color={color} /> }}
      />
      <Tabs.Screen
        name="schedule"
        options={{ title: "스케줄", tabBarIcon: ({ color, size }) => <Ionicons name="calendar-outline" size={size} color={color} /> }}
      />
      <Tabs.Screen
        name="customers"
        options={{
          title: "고객",
          headerTitle: "고객 관리",
          tabBarIcon: ({ color, size }) => <Ionicons name="people-outline" size={size} color={color} />,
          headerRight: () => (
            <Pressable onPress={openModal} style={{ marginRight: 16 }} accessibilityLabel="고객 등록">
              <Ionicons name="person-add-outline" size={24} color="#111715" />
            </Pressable>
          ),
        }}
      />
      <Tabs.Screen
        name="chat"
        options={{ title: "채팅", tabBarIcon: ({ color, size }) => <Ionicons name="chatbubble-outline" size={size} color={color} /> }}
      />
      <Tabs.Screen
        name="more"
        options={{ title: "더보기", headerShown: false, tabBarIcon: ({ color, size }) => <Ionicons name="ellipsis-horizontal" size={size} color={color} /> }}
      />
      {/* 더보기에서 들어가는 화면: 탭 줄에는 보이지 않는다 */}
      <Tabs.Screen name="posts" options={{ href: null, title: "글쓰기" }} />
      <Tabs.Screen name="notes" options={{ href: null, title: "레슨노트" }} />
      <Tabs.Screen name="revenue" options={{ href: null, title: "매출" }} />
      <Tabs.Screen name="profile" options={{ href: null, title: "내 정보" }} />
    </Tabs>
  );
}
