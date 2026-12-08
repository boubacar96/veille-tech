// Entry point: loads the data, then shows one screen per tab.
import { isStale, unreadCount } from "./logic.js";
import { renderSaved } from "./saved.js";
import { openSearch, setupSearch } from "./search.js";
import { openSettings, setupPush, setupSettings } from "./settings.js";
import * as store from "./store.js";
import { loadDigests, refreshToday, renderToday, setupToday } from "./today.js";
import { $, app, getJSON } from "./ui.js";

const SCREENS = { aujourdhui: "today", rechercher: "search", "a-lire": "saved", reglages: "settings" };
const OPEN = { today: renderToday, search: openSearch, saved: renderSaved, settings: openSettings };

function current() {
  const name = decodeURIComponent(location.hash.slice(1));
  return Object.hasOwn(SCREENS, name) ? name : "aujourdhui";
}

function refreshCounters() {
  const count = unreadCount([...app.digests.values()], app.read);
  $("tab-badge").hidden = count === 0;
  $("tab-badge").textContent = count > 99 ? "99+" : String(count);
  if (current() === "aujourdhui") refreshToday();
}

function route() {
  const name = current();
  for (const [hash, screen] of Object.entries(SCREENS)) {
    $(`screen-${screen}`).hidden = hash !== name;
    const tab = $(`tab-${screen}`);
    if (hash === name) tab.setAttribute("aria-current", "page");
    else tab.removeAttribute("aria-current");
  }
  $("days").hidden = name !== "aujourdhui";
  OPEN[SCREENS[name]]();
  window.scrollTo(0, 0);
}

async function registerWorker() {
  if (!("serviceWorker" in navigator)) return null;
  try {
    await navigator.serviceWorker.register("sw.js");
    return await navigator.serviceWorker.ready;
  } catch {
    return null;
  }
}

let loadedAt = 0;

async function loadData() {
  loadedAt = Date.now();
  try {
    const index = await getJSON("data/index.json");
    app.index = { days: index.days ?? [], archive: index.archive ?? [] };
  } catch {
    // No digest yet: the Today screen says so.
  }
  try {
    const settings = await getJSON("data/settings.json");
    if (Array.isArray(settings.categories)) app.settings = { ...app.settings, ...settings };
  } catch {
    // Without settings every article is shown under « Autres ».
  }
  await loadDigests();
}

/** Back to the front after a while (a notification was tapped, say): show what was published since. */
async function refreshIfStale() {
  if (document.visibilityState !== "visible" || !isStale(loadedAt, Date.now())) return;
  await loadData();
  route();
  refreshCounters();
}

async function start() {
  try {
    app.read = await store.readSet();
    app.saved = new Map((await store.savedList()).map((entry) => [entry.link, entry]));
  } catch {
    // Private browsing or storage refused: the app still works, without memory.
  }
  await loadData();
  app.onChange = refreshCounters;
  document.addEventListener("visibilitychange", refreshIfStale);
  setupToday();
  setupSearch();
  setupSettings();
  window.addEventListener("hashchange", route);
  route();
  refreshCounters();
  registerWorker().then(setupPush);
}

start();
