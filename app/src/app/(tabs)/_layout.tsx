import Feather from "@expo/vector-icons/Feather";
import { Tabs } from "expo-router/tabs";
import type { BottomTabBarProps } from "expo-router/tabs";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useWide, type IconName } from "../../components/ui";
import { unreadCount } from "../../lib/logic";
import { useStore } from "../../state/store";
import { radius, space, TOUCH, type, useTheme } from "../../theme";

const ITEMS: Record<string, { label: string; icon: IconName }> = {
  index: { label: "Aujourd'hui", icon: "sun" },
  search: { label: "Rechercher", icon: "search" },
  saved: { label: "À lire", icon: "bookmark" },
  settings: { label: "Réglages", icon: "sliders" },
};

function useUnread() {
  const { days, digests, marks } = useStore();
  return unreadCount(days.map((d) => digests[d]), new Set(marks.read));
}

function Bar({ state, navigateToTab }: BottomTabBarProps) {
  const theme = useTheme();
  const { wide } = useWide();
  const insets = useSafeAreaInsets();
  const unread = useUnread();
  const items = state.routes.filter((route) => ITEMS[route.name]);
  const go = (key: string, focused: boolean) => {
    if (!focused) navigateToTab(key);
  };
  const entries = items.map((route) => {
    const focused = state.routes[state.index]?.key === route.key;
    const item = ITEMS[route.name];
    const count = route.name === "index" && unread > 0 ? unread : 0;
    return { route, focused, item, count };
  });

  if (wide) {
    return (
      <View accessibilityRole="tablist" style={[styles.side, { backgroundColor: theme.card, borderColor: theme.border }]}>
        <Text style={[styles.brand, { color: theme.text }]}>Veille tech</Text>
        {entries.map(({ route, focused, item, count }) => (
          <Pressable key={route.key} accessibilityRole="tab" accessibilityState={{ selected: focused }}
            accessibilityLabel={count ? `${item.label}, ${count} non lus` : item.label}
            onPress={() => go(route.key, focused)}
            style={({ pressed }) => [styles.sideItem, { backgroundColor: focused ? theme.raised : "transparent", opacity: pressed ? 0.7 : 1 }]}>
            <Feather name={item.icon} size={18} color={focused ? theme.calm : theme.muted} />
            <Text style={[styles.sideLabel, { color: focused ? theme.text : theme.muted }]}>{item.label}</Text>
            {count > 0 && <Text style={[styles.count, { backgroundColor: theme.calm, color: theme.onAccent }]}>{count}</Text>}
          </Pressable>
        ))}
      </View>
    );
  }
  return (
    <View pointerEvents="box-none" style={[styles.floatWrap, { bottom: Math.max(insets.bottom, space.m) }]}>
      <View accessibilityRole="tablist" style={[styles.float, { backgroundColor: theme.card, borderColor: theme.border }]}>
        {entries.map(({ route, focused, item, count }) => (
          <Pressable key={route.key} accessibilityRole="tab" accessibilityState={{ selected: focused }}
            accessibilityLabel={count ? `${item.label}, ${count} non lus` : item.label}
            onPress={() => go(route.key, focused)}
            style={({ pressed }) => [styles.floatItem, { backgroundColor: focused ? theme.raised : "transparent", opacity: pressed ? 0.7 : 1 }]}>
            <View>
              <Feather name={item.icon} size={20} color={focused ? theme.calm : theme.muted} />
              {count > 0 && (
                <Text style={[styles.dotCount, { backgroundColor: theme.calm, color: theme.onAccent }]}>
                  {count > 99 ? "99+" : count}
                </Text>
              )}
            </View>
            <Text numberOfLines={1} style={[styles.floatLabel, { color: focused ? theme.text : theme.muted }]}>{item.label}</Text>
          </Pressable>
        ))}
      </View>
    </View>
  );
}

export default function TabsLayout() {
  const theme = useTheme();
  const { wide } = useWide();
  return (
    <Tabs tabBar={(props) => <Bar {...props} />}
      screenOptions={{ headerShown: false, tabBarPosition: wide ? "left" : "bottom", sceneStyle: { backgroundColor: theme.bg } }}>
      <Tabs.Screen name="index" options={{ title: "Aujourd'hui" }} />
      <Tabs.Screen name="search" options={{ title: "Rechercher" }} />
      <Tabs.Screen name="saved" options={{ title: "À lire" }} />
      <Tabs.Screen name="settings" options={{ title: "Réglages" }} />
    </Tabs>
  );
}

const styles = StyleSheet.create({
  side: { width: 232, borderRightWidth: 1, paddingVertical: space.xl, paddingHorizontal: space.m, gap: space.xs },
  brand: { fontSize: type.big, fontWeight: "800", paddingHorizontal: space.m, marginBottom: space.l },
  sideItem: { minHeight: TOUCH, flexDirection: "row", alignItems: "center", gap: space.m, paddingHorizontal: space.m, borderRadius: radius.s },
  sideLabel: { flex: 1, fontSize: type.body, fontWeight: "600" },
  count: { fontSize: type.small, fontWeight: "700", paddingHorizontal: space.s, borderRadius: 10, overflow: "hidden" },
  floatWrap: { position: "absolute", left: space.m, right: space.m, alignItems: "center" },
  float: { flexDirection: "row", width: "100%", maxWidth: 480, borderRadius: radius.l + 6, borderWidth: 1, padding: space.xs,
    shadowColor: "#000", shadowOpacity: 0.25, shadowRadius: 16, shadowOffset: { width: 0, height: 6 }, elevation: 8 },
  floatItem: { flex: 1, minHeight: 54, alignItems: "center", justifyContent: "center", gap: 2, borderRadius: radius.l },
  floatLabel: { fontSize: 13, fontWeight: "600" },
  dotCount: { position: "absolute", top: -8, left: 14, fontSize: 13, fontWeight: "700", paddingHorizontal: 5, borderRadius: 8,
    overflow: "hidden", minWidth: 18, textAlign: "center" },
});
