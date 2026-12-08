import { Alert, Platform } from "react-native";

/** A yes/no question: the phone's dialog, or the browser's on the website. */
export function confirm(title: string, message: string, yes: string, no: string): Promise<boolean> {
  if (Platform.OS === "web") {
    return Promise.resolve(typeof window !== "undefined" && window.confirm(`${title}\n\n${message}`));
  }
  return new Promise((resolve) => {
    Alert.alert(title, message, [
      { text: no, style: "cancel", onPress: () => resolve(false) },
      { text: yes, style: "destructive", onPress: () => resolve(true) },
    ], { cancelable: true, onDismiss: () => resolve(false) });
  });
}

/** Logout that never drops unsent gestures without asking first. */
export async function logoutWithCheck(logout: (o?: { force?: boolean }) => Promise<number>): Promise<void> {
  const waiting = await logout();
  if (waiting === 0) return;
  const gestures = waiting === 1 ? "1 geste pas encore envoyé" : `${waiting} gestes pas encore envoyés`;
  const go = await confirm(gestures,
    "Ils seront perdus si tu te déconnectes maintenant. Attends le retour du réseau pour les envoyer.",
    "Se déconnecter quand même", "Attendre");
  if (go) await logout({ force: true });
}
