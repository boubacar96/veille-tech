import { useEffect, useState } from "react";
import { ActivityIndicator, KeyboardAvoidingView, Platform, Pressable, StyleSheet, Text, TextInput, View } from "react-native";

import { normalizeServerUrl } from "../lib/server";
import { queue } from "../state/queue";
import { confirm } from "./confirm";
import { useSession } from "../state/session";
import { isWeb, serverStore } from "../storage";
import { radius, space, TOUCH, type, useTheme } from "../theme";

function plural(n: number, one: string, many: string) {
  return `${n} ${n === 1 ? one : many}`;
}

/** Shown instead of the app while signed out; the screen asked for stays underneath. */
export function LoginScreen() {
  const theme = useTheme();
  const { login, status, notice } = useSession();
  const [server, setServer] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!isWeb) serverStore.get().then((url) => url && setServer(url));
  }, []);

  const waiting = queue.ops.length;

  async function submit() {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      let base: string | null = null;
      try {
        base = isWeb ? null : normalizeServerUrl(server);
      } catch {
        // a badly typed address: login() gives the message
      }
      const lost = base ? queue.wouldDrop(base) : 0;
      if (lost > 0) {
        const go = await confirm(
          `${plural(lost, "geste non envoyé", "gestes non envoyés")}`,
          `${lost === 1 ? "Il concerne" : "Ils concernent"} un autre serveur et ${lost === 1 ? "sera perdu" : "seront perdus"} si tu te connectes à celui-ci.`,
          "Se connecter quand même", "Annuler");
        if (!go) return;
      }
      await login(server, password);
      setPassword("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Connexion impossible.");
    } finally {
      setBusy(false);
    }
  }

  const input = [styles.input, { backgroundColor: theme.raised, color: theme.text, borderColor: theme.border }];
  return (
    <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined}
      style={[styles.page, { backgroundColor: theme.bg }]}>
      <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
        <Text accessibilityRole="header" style={[styles.title, { color: theme.text }]}>Veille tech</Text>
        <Text style={[styles.lead, { color: theme.muted }]}>
          {isWeb ? "Entre ton mot de passe pour lire ta veille." : "Connecte l'application à ton serveur."}
        </Text>
        {status === "expired" && (
          <Text style={[styles.info, { color: theme.alert }]}>
            Ta session a expiré : reconnecte-toi.
            {waiting > 0 ? ` ${plural(waiting, "geste sera envoyé", "gestes seront envoyés")} après la connexion à ce même serveur.` : ""}
          </Text>
        )}
        {notice && <Text style={[styles.info, { color: theme.alert }]}>{notice}</Text>}
        {!isWeb && (
          <>
            <Text style={[styles.label, { color: theme.text }]} nativeID="server-label">Adresse de ton serveur</Text>
            <TextInput accessibilityLabelledBy="server-label" accessibilityLabel="Adresse de ton serveur"
              value={server} onChangeText={setServer} placeholder="veille.mondomaine.fr"
              placeholderTextColor={theme.muted} autoCapitalize="none" autoCorrect={false} keyboardType="url"
              textContentType="URL" style={input} />
          </>
        )}
        <Text style={[styles.label, { color: theme.text }]} nativeID="password-label">Mot de passe</Text>
        <TextInput accessibilityLabelledBy="password-label" accessibilityLabel="Mot de passe" value={password}
          onChangeText={setPassword} secureTextEntry autoCapitalize="none" autoCorrect={false}
          textContentType="password" autoComplete="current-password" onSubmitEditing={submit} style={input} />
        {error && <Text accessibilityLiveRegion="polite" style={[styles.error, { color: theme.danger }]}>{error}</Text>}
        <Pressable accessibilityRole="button" onPress={submit} disabled={busy || !password}
          style={({ pressed }) => [styles.button, { backgroundColor: theme.calm, opacity: busy || !password ? 0.5 : pressed ? 0.8 : 1 }]}>
          {busy ? <ActivityIndicator color={theme.onAccent} /> :
            <Text style={[styles.buttonText, { color: theme.onAccent }]}>Se connecter</Text>}
        </Pressable>
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, justifyContent: "center", padding: space.l },
  card: { width: "100%", maxWidth: 420, alignSelf: "center", padding: space.xl, borderRadius: radius.l, borderWidth: 1 },
  title: { fontSize: type.huge, fontWeight: "700", marginBottom: space.xs },
  lead: { fontSize: type.body, marginBottom: space.l },
  info: { fontSize: type.body, marginBottom: space.m },
  label: { fontSize: type.small, fontWeight: "600", marginTop: space.m, marginBottom: space.xs },
  input: { minHeight: TOUCH, borderWidth: 1, borderRadius: radius.s, paddingHorizontal: space.m, fontSize: type.body },
  error: { fontSize: type.body, marginTop: space.m },
  button: { minHeight: TOUCH, borderRadius: radius.s, alignItems: "center", justifyContent: "center", marginTop: space.xl },
  buttonText: { fontSize: type.title, fontWeight: "700" },
});
