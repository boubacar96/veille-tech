import { useColorScheme } from "react-native";

// Dark cards by default (the approved mockup); light when the device is set to light.
const dark = {
  scheme: "dark" as "dark" | "light",
  bg: "#12161C",
  card: "#1B212A",
  raised: "#232B36",
  border: "#2A3340",
  text: "#E8ECF1",
  muted: "#97A3B3",
  alert: "#F2A24A",
  alertSoft: "#3A2B1A",
  calm: "#6FD0B0",
  calmSoft: "#183229",
  danger: "#F07167",
  onAccent: "#12161C",
};

const light: typeof dark = {
  scheme: "light",
  bg: "#F2F4F7",
  card: "#FFFFFF",
  raised: "#EEF1F5",
  border: "#DCE2E9",
  text: "#16202B",
  muted: "#5A6676",
  alert: "#B4620E",
  alertSoft: "#FBEBD8",
  calm: "#1F7F62",
  calmSoft: "#DDF3EB",
  danger: "#C0392B",
  onAccent: "#FFFFFF",
};

export type Theme = typeof dark;

export function useTheme(): Theme {
  return useColorScheme() === "light" ? light : dark;
}

export const space = { xs: 4, s: 8, m: 12, l: 16, xl: 24 };
export const radius = { s: 8, m: 14, l: 20 };
export const type = { small: 13, body: 15, title: 17, big: 24, huge: 30 };
export const TOUCH = 44;
