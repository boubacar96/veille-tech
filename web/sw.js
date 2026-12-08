"use strict";

const CACHE = "veille-v4";
const SHELL = [
  "./", "index.html", "style.css", "manifest.webmanifest", "icon-192.png", "icon-512.png",
  "js/main.js", "js/logic.js", "js/store.js", "js/ui.js", "js/today.js", "js/search.js", "js/saved.js",
  "js/settings.js", "js/github.js",
];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  );
});

// Network first, cache as fallback: the latest digest stays readable offline.
self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET" || new URL(request.url).origin !== self.location.origin) return;
  event.respondWith(
    fetch(request)
      .then((response) => {
        if (response.ok) {
          const copy = response.clone();
          caches.open(CACHE).then((cache) => cache.put(request, copy));
        }
        return response;
      })
      .catch(() => caches.match(request, { ignoreSearch: true })),
  );
});

self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = {};
  }
  event.waitUntil(self.registration.showNotification(data.title || "Veille tech", {
    body: data.body || "Du nouveau dans ta veille.",
    icon: "icon-192.png",
    badge: "icon-192.png",
    tag: "veille-du-jour",
    renotify: true, // one notification in the tray, but each new one rings
  }));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((windows) => {
      const open = windows.find((w) => w.url.startsWith(self.registration.scope));
      if (!open) return self.clients.openWindow(self.registration.scope);
      // The app may have been open since the morning: reload it on what was just announced.
      return open.navigate(self.registration.scope).then((client) => (client || open).focus(), () => open.focus());
    }),
  );
});
