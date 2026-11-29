// 수강권 남은 횟수 막대: 남은 만큼 채워진 가는 막대 하나. 수강권이 나오는 곳마다 같은 모양으로 쓴다 (숫자는 호출한 쪽이 옆에 적는다)
import { StyleSheet, View } from "react-native";

export function PassBar({ total, used, size = "md" }: { total: number; used: number; size?: "sm" | "md" }) {
  if (total <= 0) return null;
  const left = Math.min(Math.max(total - used, 0), total);
  const height = size === "sm" ? 4 : 6;
  return (
    <View
      style={[st.track, { height, borderRadius: height / 2 }]}
      accessible accessibilityRole="progressbar"
      accessibilityLabel={`${total}회 중 ${left}회 남음`}
    >
      <View style={[st.fill, { width: `${(left / total) * 100}%`, borderRadius: height / 2 }]} />
    </View>
  );
}

const st = StyleSheet.create({
  track: { backgroundColor: "#dde2de", overflow: "hidden", alignSelf: "stretch" },
  fill: { height: "100%", backgroundColor: "#111715" },
});
