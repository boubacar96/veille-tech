"use strict";

const SECTIONS = [
  ["securite", "Sécurité", "🔐"],
  ["systeme", "Système", "🖥️"],
  ["ia", "IA", "🤖"],
  ["dev", "Développement", "💻"],
  ["maintenance", "Maintenance", "🔧"],
];
const STALE_HOURS = 26;
const $ = (id) => document.getElementById(id);

function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  Object.assign(node, props);
  for (const child of children) {
    if (child != null) node.append(child);
  }
  return node;
}

function safeLink(url, text) {
  const ok = typeof url === "string" && /^https?:\/\//i.test(url);
  if (!ok) return el("span", { textContent: text });
  return el("a", { href: url, textContent: text, target: "_blank", rel: "noopener noreferrer" });
}

function longDate(iso) {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" });
}

function shortDate(iso, index) {
  if (index === 0) return "Dernier";
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString("fr-FR", { weekday: "short", day: "numeric" });
}

async function getJSON(path) {
  const response = await fetch(path, { cache: "no-cache" });
  if (!response.ok) throw new Error(`${path} : ${response.status}`);
  return response.json();
}

function renderDays(days, current) {
  const nav = $("days");
  nav.replaceChildren(...days.map((day, i) => {
    const button = el("button", { type: "button", textContent: shortDate(day, i) });
    if (day === current) button.setAttribute("aria-current", "date");
    button.addEventListener("click", () => show(days, day));
    return button;
  }));
}

function renderAlert(alert) {
  const todo = alert.action
    ? el("p", { className: "todo" }, el("strong", { textContent: "Quoi faire : " }), alert.action)
    : null;
  return el("li", { className: "alert" },
    el("h2", {}, safeLink(alert.link, alert.title)),
    alert.summary ? el("p", { textContent: alert.summary }) : null,
    todo,
    el("p", { className: "source", textContent: alert.source }));
}

function renderSection([key, label, emoji], entries) {
  const section = el("section", { className: "section" });
  section.style.setProperty("--accent", `var(--${key})`);
  section.append(el("h2", { textContent: `${emoji} ${label}` }));
  if (!entries || entries.length === 0) {
    section.append(el("p", { className: "empty", textContent: "Rien de marquant aujourd'hui." }));
    return section;
  }
  section.append(el("ul", {}, ...entries.map((entry) => el("li", { className: "entry" },
    safeLink(entry.link, entry.title),
    entry.summary ? el("p", { textContent: entry.summary }) : null,
    el("span", { className: "source", textContent: entry.source })))));
  return section;
}

function notices(digest) {
  const lines = [];
  const ageHours = (Date.now() - new Date(digest.generated_at).getTime()) / 36e5;
  if (ageHours > STALE_HOURS) {
    lines.push(`Ce résumé date du ${longDate(digest.date)} : le résumé suivant n'est pas arrivé. Vérifie l'onglet Actions du dépôt GitHub.`);
  }
  if (!digest.ai) lines.push("Le résumé automatique n'a pas pu être rédigé : les titres d'origine sont affichés.");
  return lines.join(" ");
}

function renderDigest(digest, isLatest) {
  const alerts = digest.alerts || [];
  $("date").textContent = longDate(digest.date);
  $("status").classList.toggle("has-alerts", alerts.length > 0);
  $("status-line").textContent = alerts.length === 0
    ? "Rien d'urgent ce matin"
    : `${alerts.length} alerte${alerts.length > 1 ? "s" : ""} à traiter`;

  const text = isLatest ? notices(digest) : (!digest.ai ? notices({ ...digest, generated_at: new Date().toISOString() }) : "");
  $("notice").hidden = !text;
  $("notice").textContent = text;

  $("alerts").replaceChildren(...alerts.map(renderAlert));
  $("sections").replaceChildren(...SECTIONS.map((s) => renderSection(s, (digest.sections || {})[s[0]])));

  const tip = digest.tip;
  $("tip").hidden = !tip;
  if (tip) {
    $("tip-text").textContent = tip.text;
    const link = safeLink(tip.source_url, `Source : ${tip.source_name}`);
    link.id = "tip-link";
    $("tip-link").replaceWith(link);
  }

  const failed = digest.failed_sources || [];
  $("failed").hidden = failed.length === 0;
  $("failed").textContent = `Sources indisponibles ce jour-là : ${failed.join(", ")}.`;
}

async function show(days, day) {
  renderDays(days, day);
  try {
    renderDigest(await getJSON(`data/${day}.json`), day === days[0]);
  } catch {
    $("status-line").textContent = "Résumé illisible";
    $("notice").hidden = false;
    $("notice").textContent = "Ce résumé n'a pas pu être chargé. Reconnecte-toi puis rouvre l'application.";
  }
  window.scrollTo(0, 0);
}

async function start() {
  try {
    const { days } = await getJSON("data/index.json");
    if (!days || days.length === 0) throw new Error("vide");
    await show(days, days[0]);
  } catch {
    $("date").textContent = "";
    $("status-line").textContent = "Pas encore de résumé";
    $("notice").hidden = false;
    $("notice").textContent = "Aucun résumé n'est disponible. Le premier arrive après la prochaine exécution automatique, vers 7 h.";
  }
}

/* Notifications */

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

async function setupPush(registration) {
  if (!("PushManager" in window) || !registration) return;
  let config;
  try {
    config = await getJSON("config.json");
  } catch {
    return;
  }
  if (!config.vapidPublicKey) return;
  $("push").hidden = false;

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

async function registerWorker() {
  if (!("serviceWorker" in navigator)) return null;
  try {
    await navigator.serviceWorker.register("sw.js");
    return await navigator.serviceWorker.ready;
  } catch {
    return null;
  }
}

start();
registerWorker().then(setupPush);
