import { Linking, Platform, Share } from "react-native";

import { isSafeUrl } from "./lib/logic";

/** Only http(s) links open, in the phone's browser or a new tab: never inside the app. */
export async function openLink(url: unknown): Promise<void> {
  if (!isSafeUrl(url)) return;
  if (Platform.OS === "web") {
    window.open(url, "_blank", "noopener,noreferrer");
    return;
  }
  await Linking.openURL(url);
}

/** "shared", "copied" (website without a share sheet) or "none". */
export async function shareLink(title: string, url: string): Promise<"shared" | "copied" | "none"> {
  if (!isSafeUrl(url)) return "none";
  if (Platform.OS !== "web") {
    await Share.share({ title, message: `${title}\n${url}` });
    return "shared";
  }
  const nav = typeof navigator !== "undefined" ? navigator : undefined;
  if (nav?.share) {
    try {
      await nav.share({ title, url });
      return "shared";
    } catch {
      return "none"; // closed by the user
    }
  }
  if (nav?.clipboard) {
    await nav.clipboard.writeText(url);
    return "copied";
  }
  return "none";
}

export const nvdLink = (cve: string) => `https://nvd.nist.gov/vuln/detail/${encodeURIComponent(cve)}`;
