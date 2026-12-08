import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { ActivityIndicator, View } from "react-native";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";

import { LoginScreen } from "../components/LoginScreen";
import { OfflineBanner } from "../components/OfflineBanner";
import { SessionProvider, useSession } from "../state/session";
import { StoreProvider } from "../state/store";
import { useTheme } from "../theme";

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
      <OfflineBanner />
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: theme.bg } }} />
    </>
  );
}

export default function RootLayout() {
  const theme = useTheme();
  return (
    <SafeAreaProvider>
      <SessionProvider>
        <StoreProvider>
          <SafeAreaView style={{ flex: 1, backgroundColor: theme.bg }} edges={["top"]}>
            <StatusBar style={theme.scheme === "light" ? "dark" : "light"} />
            <Gate />
          </SafeAreaView>
        </StoreProvider>
      </SessionProvider>
    </SafeAreaProvider>
  );
}
