// Where the app keeps things on the device. The session token lives in the phone's secure store;
// the website has no token at all (its session is an HttpOnly cookie the page cannot read).
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as SecureStore from "expo-secure-store";
import { Platform } from "react-native";

import type { Storage } from "./lib/sync";
import type { Digest, Marks, ServerState, Settings } from "./lib/types";

export const isWeb = Platform.OS === "web";

export const storage: Storage = {
  getItem: (key) => AsyncStorage.getItem(key),
  setItem: (key, value) => AsyncStorage.setItem(key, value),
  removeItem: (key) => AsyncStorage.removeItem(key),
};

const TOKEN = "veille.token";
const SERVER = "veille.server";
const COPY = "veille.copy";

export const tokenStore = {
  get: async (): Promise<string | null> => (isWeb ? null : SecureStore.getItemAsync(TOKEN)),
  set: async (token: string): Promise<void> => { if (!isWeb) await SecureStore.setItemAsync(TOKEN, token); },
  clear: async (): Promise<void> => { if (!isWeb) await SecureStore.deleteItemAsync(TOKEN); },
};

/** The last server address typed on the phone, offered again on the login screen. */
export const serverStore = {
  get: () => AsyncStorage.getItem(SERVER),
  set: (url: string) => AsyncStorage.setItem(SERVER, url),
};

/** What the phone shows without network: the last 7 days, the marks, the settings. */
export type LocalCopy = {
  state: ServerState | null;
  digests: Record<string, Digest>;
  marks: Marks;
  settings: { settings: Settings; version: number } | null;
  savedAt: string;
};

export const copyStore = {
  async get(): Promise<LocalCopy | null> {
    if (isWeb) return null; // the website is online only
    try {
      const raw = JSON.parse((await AsyncStorage.getItem(COPY)) ?? "null");
      return raw && typeof raw === "object" && raw.marks ? (raw as LocalCopy) : null;
    } catch {
      return null;
    }
  },
  async set(copy: LocalCopy): Promise<void> {
    if (!isWeb) await AsyncStorage.setItem(COPY, JSON.stringify(copy));
  },
  clear: () => AsyncStorage.removeItem(COPY),
};
