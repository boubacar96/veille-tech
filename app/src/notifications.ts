import Constants from "expo-constants";
import * as Device from "expo-device";
import * as Notifications from "expo-notifications";
import { Platform } from "react-native";

import type { Api } from "./lib/api";
import { TouchMemory } from "./lib/touches";

const isWeb = Platform.OS === "web";

if (!isWeb) {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: false,
    }),
  });
}

function base64ToBytes(base64: string): Uint8Array<ArrayBuffer> {
  const padded = (base64 + "=".repeat((4 - (base64.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(padded);
  const bytes = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i += 1) bytes[i] = raw.charCodeAt(i);
  return bytes;
}

async function enableWeb(api: Api): Promise<void> {
  if (typeof window === "undefined" || !("serviceWorker" in navigator) || !("PushManager" in window)) {
    throw new Error("Ce navigateur ne sait pas recevoir de notifications.");
  }
  const permission = await Notification.requestPermission();
  if (permission !== "granted") throw new Error("Notifications refusées : autorise-les dans les réglages du navigateur.");
  const registration = await navigator.serviceWorker.register("/sw.js");
  await navigator.serviceWorker.ready;
  const key = await api.pushKey();
  const existing = await registration.pushManager.getSubscription();
  const subscription = existing ?? await registration.pushManager.subscribe({
    userVisibleOnly: true, applicationServerKey: base64ToBytes(key),
  });
  await api.addDevice("web", JSON.stringify(subscription));
}

async function enableNative(api: Api): Promise<void> {
  if (!Device.isDevice) throw new Error("Les notifications demandent un vrai téléphone.");
  if (Platform.OS === "android") {
    await Notifications.setNotificationChannelAsync("alertes", {
      name: "Alertes", importance: Notifications.AndroidImportance.HIGH,
    });
  }
  let { status } = await Notifications.getPermissionsAsync();
  if (status !== "granted") ({ status } = await Notifications.requestPermissionsAsync());
  if (status !== "granted") throw new Error("Notifications refusées : autorise-les dans les réglages du téléphone.");
  const projectId = Constants.expoConfig?.extra?.eas?.projectId ?? Constants.easConfig?.projectId;
  if (!projectId) throw new Error("Notifications indisponibles : cette version de l'application a été construite sans projet Expo (voir le guide).");
  const token = await Notifications.getExpoPushTokenAsync({ projectId });
  await api.addDevice("expo", token.data);
}

/** Asks permission and registers this phone or browser on the server. Errors carry a French message. */
export function enableNotifications(api: Api): Promise<void> {
  return isWeb ? enableWeb(api) : enableNative(api);
}

const touches = new TouchMemory();

/** On the phone: a touched notification opens the alert it names, or « Aujourd'hui », once. */
export function listenToTouches(open: (link: string | null) => void): () => void {
  if (isWeb) return () => {};
  const read = (response: Notifications.NotificationResponse | null) => {
    const touch = touches.take(response);
    if (!touch) return;
    Notifications.clearLastNotificationResponse();
    open(touch.link);
  };
  void Notifications.getLastNotificationResponseAsync().then(read);
  const sub = Notifications.addNotificationResponseReceivedListener(read);
  return () => sub.remove();
}
