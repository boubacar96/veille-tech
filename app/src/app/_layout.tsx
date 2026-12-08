import { router, Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { useEffect, useRef } from "react";
import { ActivityIndicator, View } from "react-native";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";

import { LoginScreen } from "../components/LoginScreen";
import { OfflineBanner } from "../components/OfflineBanner";
import { ToastProvider } from "../components/Toast";
import { listenToTouches } from "../notifications";
import { SessionProvider, useSession } from "../state/session";
import { StoreProvider, useStore } from "../state/store";
import { useTheme } from "../theme";

/** A touched notification opens its alert (or « Aujourd'hui ») and reads the server again. */
function NotificationTouches() {
  const { refresh } = useStore();
  // refresh changes with every new digest: hold it in a ref so the listener is set up once
  const latest = useRef(refresh);
  useEffect(() => { latest.current = refresh; }, [refresh]);
  useEffect(() => listenToTouches((link) => {
    if (link) router.push({ pathname: "/alert", params: { link } });
    else router.navigate("/");
    void latest.current();
  }), []);
  return null;
}

function Gate() {
  const theme = useTheme();
  const { status } = useSession();
  if (status === "loading") {
    return (
      <View style={{ flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: theme.bg }}>
        <ActivityIndicator color={theme.calm} accessibilityLabel="Chargement" />
      </View>
    );
  }
  // signed out: the login screen covers the app, the address asked for is kept
  if (status !== "signedIn") return <LoginScreen />;
  return (
    <>
      <NotificationTouches />
      <OfflineBanner />
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: theme.bg } }}>
        <Stack.Screen name="(tabs)" />
        <Stack.Screen name="alert" options={{ presentation: "card" }} />
      </Stack>
    </>
  );
}

export default function RootLayout() {
  const theme = useTheme();
  return (
    <SafeAreaProvider>
      <SessionProvider>
        <StoreProvider>
          <ToastProvider>
            <SafeAreaView style={{ flex: 1, backgroundColor: theme.bg }} edges={["top"]}>
              <StatusBar style={theme.scheme === "light" ? "dark" : "light"} />
              <Gate />
            </SafeAreaView>
          </ToastProvider>
        </StoreProvider>
      </SessionProvider>
    </SafeAreaProvider>
  );
}
