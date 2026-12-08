// Shared state and DOM helpers. Text only ever enters the page through
// textContent: nothing from a feed or from the AI is parsed as HTML.
import { isSafeUrl } from "./logic.js";
import * as store from "./store.js";

export const $ = (id) => document.getElementById(id);

export const app = {
  index: { days: [], archive: [] },
  settings: { categories: [], sources: [], notifications: { mode: "alerts", start: 7, end: 21 } },
  digests: new Map(), // day -> digest, newest first
  read: new Set(), // links already opened
  saved: new Map(), // link -> kept entry
  onChange: () => {}, // set by main.js: refresh the counters
};

export function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  Object.assign(node, props);
  for (const child of children) {
    if (child != null) node.append(child);
  }
  return node;
}

export function safeLink(url, text) {
  if (!isSafeUrl(url)) return el("span", { textContent: text });
  return el("a", { href: url, textContent: text, target: "_blank", rel: "noopener noreferrer" });
}

function dayDate(iso) {
  const [y, m, d] = String(iso).split("-").map(Number);
  return new Date(y, m - 1, d);
}

export function longDate(iso) {
  return dayDate(iso).toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" });
}

export function shortDate(iso) {
  return dayDate(iso).toLocaleDateString("fr-FR", { day: "numeric", month: "short" });
}

export async function getJSON(path) {
  const response = await fetch(path, { cache: "no-cache" });
  if (!response.ok) throw new Error(`${path} : ${response.status}`);
  return response.json();
}

let toastTimer = 0;
export function toast(text) {
  $("toast").textContent = text;
  $("toast").hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { $("toast").hidden = true; }, 3000);
}

export async function share(entry) {
  if (navigator.share) {
    try {
      await navigator.share({ title: entry.title, url: entry.link });
      return;
    } catch (error) {
      if (error.name === "AbortError") return; // the share sheet was closed
    }
  }
  try {
    await navigator.clipboard.writeText(entry.link);
    toast("Lien copié");
  } catch {
    toast("Partage impossible sur cet appareil");
  }
}

export function markRead(links) {
  const fresh = links.filter((link) => !app.read.has(link));
  if (fresh.length === 0) return;
  for (const link of fresh) app.read.add(link);
  store.markRead(fresh).catch(() => {}); // still read for this visit if the phone refuses storage
  app.onChange();
}

export async function toggleSaved(entry) {
  try {
    if (app.saved.has(entry.link)) {
      await store.unsave(entry.link);
      app.saved.delete(entry.link);
    } else {
      const kept = {
        link: entry.link, title: entry.title, summary: entry.summary ?? "", source: entry.source ?? "",
        category: entry.category ?? "", day: entry.day ?? "", savedAt: Date.now(),
      };
      await store.save(kept);
      app.saved.set(kept.link, kept);
      navigator.storage?.persist?.().catch(() => {}); // ask Android not to evict kept articles
    }
  } catch {
    toast("Ce téléphone refuse l'enregistrement : libère de l'espace ou quitte la navigation privée.");
  }
  app.onChange();
}

/**
 * One article: title, summary, then source and the Garder / Partager actions.
 * `extra` nodes go between the summary and the actions (alert sheet).
 */
export function entryCard(entry, { extra = [], removeLabel = "", onSavedChange = () => {} } = {}) {
  const item = el("li", { className: "entry" });
  item.classList.toggle("unread", !app.read.has(entry.link));

  const title = safeLink(entry.link, entry.title);
  title.classList.add("entry-title");
  const usable = isSafeUrl(entry.link);
  if (usable) {
    for (const type of ["click", "auxclick"]) {
      title.addEventListener(type, () => {
        item.classList.remove("unread");
        markRead([entry.link]);
      });
    }
  }
  item.append(el("span", { className: "unread-mark", textContent: "Non lu : " }), title);
  if (entry.summary) item.append(el("p", { className: "entry-summary", textContent: entry.summary }));
  item.append(...extra);

  const foot = el("div", { className: "entry-foot" });
  const origin = [entry.source, entry.day ? shortDate(entry.day) : ""].filter(Boolean).join(", ");
  foot.append(el("span", { className: "source", textContent: origin }));
  if (usable) {
    const keep = el("button", { type: "button", className: "act" });
    const paint = () => {
      const kept = app.saved.has(entry.link);
      keep.textContent = kept ? (removeLabel || "Gardé") : "Garder";
      if (!removeLabel) keep.setAttribute("aria-pressed", String(kept));
    };
    paint();
    keep.addEventListener("click", async () => {
      await toggleSaved(entry);
      paint();
      onSavedChange();
    });
    const send = el("button", { type: "button", className: "act", textContent: "Partager" });
    send.addEventListener("click", () => share(entry));
    foot.append(keep, send);
  }
  item.append(foot);
  return item;
}
