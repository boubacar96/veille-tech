import { Pressable, ScrollView, Text } from "react-native";

import { logoutWithCheck } from "../components/confirm";
import { useSession } from "../state/session";
import { useStore } from "../state/store";
import { useTheme } from "../theme";

// Temporary screen: replaced by the tabs in task 8.
export default function Today() {
  const theme = useTheme();
  const { logout } = useSession();
  const { state, days, marks, loading } = useStore();
  const name = state?.profile.first_name;
  return (
    <ScrollView contentContainerStyle={{ padding: 16, gap: 12 }}>
      <Text style={{ color: theme.text, fontSize: 24 }}>{name ? `Bonjour ${name}` : "Bonjour"}</Text>
      <Text style={{ color: theme.muted }}>{loading ? "Mise à jour…" : `${days.length} jour(s), ${marks.saved.length} favori(s)`}</Text>
      <Text style={{ color: theme.muted }}>Dernier passage : {state?.last_run?.at ?? "aucun"}</Text>
      <Pressable accessibilityRole="button" onPress={() => logoutWithCheck(logout)}>
        <Text style={{ color: theme.danger }}>Se déconnecter</Text>
      </Pressable>
    </ScrollView>
  );
}
