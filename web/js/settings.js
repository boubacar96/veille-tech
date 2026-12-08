// Screen « Réglages ».
import { $, getJSON } from "./ui.js";

function keyBytes(base64url) {
  const base64 = (base64url + "=".repeat((4 - (base64url.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/");
  return Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
}

function showSubscription(subscription) {
  $("push-button").textContent = "Notifications activées";
  $("push-help").hidden = false;
  $("push-subscription").hidden = false;
  $("push-copy").hidden = false;
  $("push-subscription").value = JSON.stringify(subscription);
}

/** Notifications on this phone: the subscription is copied once into a GitHub secret. */
export async function setupPush(registration) {
  if (!("PushManager" in window) || !registration) return;
  let config;
  try {
    config = await getJSON("config.json");
  } catch {
    return;
  }
  if (!config.vapidPublicKey) return;
  $("push").hidden = false;
  $("push-missing").hidden = true;

  const existing = await registration.pushManager.getSubscription();
  if (existing) showSubscription(existing);

  $("push-button").addEventListener("click", async () => {
    const permission = await Notification.requestPermission();
    if (permission !== "granted") {
      $("push-button").textContent = "Notifications refusées : autorise-les dans les réglages du téléphone";
      return;
    }
    const subscription = await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: keyBytes(config.vapidPublicKey),
    });
    showSubscription(subscription);
  });

  $("push-copy").addEventListener("click", async () => {
    await navigator.clipboard.writeText($("push-subscription").value);
    $("push-copy").textContent = "Copié";
  });
}

export function openSettings() {}

export function setupSettings() {}
