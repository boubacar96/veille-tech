import { StyleSheet, Text, View } from "react-native";

import { useStore } from "../state/store";
import { isWeb } from "../storage";
import { space, type, useTheme } from "../theme";

export function hourLabel(date: Date): string {
  return `${String(date.getHours()).padStart(2, "0")} h ${String(date.getMinutes()).padStart(2, "0")}`;
}

/** The phone keeps showing its copy; the website says plainly that the server cannot be reached. */
export function OfflineBanner() {
  const theme = useTheme();
  const { offline, lastSync } = useStore();
  if (!offline) return null;
  const text = isWeb
    ? "Serveur injoignable : les informations affichées peuvent dater. Réessaie dans un instant."
    : lastSync ? `Hors connexion, dernière mise à jour à ${hourLabel(lastSync)}` : "Hors connexion";
  return (
    <View accessibilityRole="alert" style={[styles.bar, { backgroundColor: theme.alertSoft }]}>
      <Text style={[styles.text, { color: theme.text }]}>{text}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { paddingVertical: space.s, paddingHorizontal: space.l },
  text: { fontSize: type.small, textAlign: "center" },
});
