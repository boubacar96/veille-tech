import type { ExpoConfig } from "expo/config";

// Nothing specific to one person lives here: the Expo account, the project id and the Firebase file
// come from EAS environment variables (see the README). The same APK works with any server.
const owner = process.env.EXPO_OWNER;
const projectId = process.env.EAS_PROJECT_ID;

const config: ExpoConfig = {
  name: "Veille tech",
  slug: "veille-tech",
  version: "3.0.0",
  orientation: "portrait",
  icon: "./assets/images/icon.png",
  scheme: "veilletech",
  userInterfaceStyle: "automatic",
  ...(owner ? { owner } : {}),
  android: {
    package: process.env.ANDROID_PACKAGE ?? "fr.veilletech.app",
    ...(process.env.GOOGLE_SERVICES_JSON ? { googleServicesFile: process.env.GOOGLE_SERVICES_JSON } : {}),
    adaptiveIcon: { foregroundImage: "./assets/images/icon.png", backgroundColor: "#12161C" },
  },
  web: { output: "single", favicon: "./assets/images/favicon.png", name: "Veille tech", lang: "fr" },
  plugins: [
    "expo-router",
    "expo-secure-store",
    ["expo-notifications", { color: "#F2A24A" }],
    ["expo-splash-screen", { image: "./assets/images/icon.png", imageWidth: 120, backgroundColor: "#12161C" }],
  ],
  experiments: { typedRoutes: true, reactCompiler: true },
  extra: projectId ? { eas: { projectId } } : {},
};

export default config;
