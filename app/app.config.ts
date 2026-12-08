import type { ExpoConfig } from "expo/config";

// Completed in task 9 (EAS identifiers come from environment variables, never from the code).
const config: ExpoConfig = {
  name: "Veille tech",
  slug: "veille-tech",
  version: "3.0.0",
  orientation: "portrait",
  icon: "./assets/images/icon.png",
  scheme: "veilletech",
  userInterfaceStyle: "dark",
  web: { output: "single", favicon: "./assets/images/favicon.png" },
  plugins: ["expo-router", "expo-secure-store", "expo-notifications"],
  experiments: { typedRoutes: true, reactCompiler: true },
};

export default config;
