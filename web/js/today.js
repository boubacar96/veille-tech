// Screen « Aujourd'hui » : the state of the day, alerts first, then the user's categories.
import { digestEntries, groupSections, olderUnreadAlerts, unreadCount } from "./logic.js";
import { $, app, el, entryCard, getJSON, longDate, markRead, safeLink, shortDate } from "./ui.js";

// Passes run every 2 hours from 7 h to 21 h: the longest normal silence is the night.
const STALE_HOURS = 14;
const NVD = "https://nvd.nist.gov/vuln/detail/";
let shown = null;

export async function loadDigests() {
  const days = app.index.days ?? [];
  const loaded = await Promise.allSettled(days.map((day) => getJSON(`data/${day}.json`)));
  app.digests = new Map();
  loaded.forEach((result, i) => {
    if (result.status === "fulfilled") app.digests.set(days[i], result.value);
  });
}

export function allLinks() {
  return [...app.digests.values()].flatMap((digest) => digestEntries(digest).map((entry) => entry.link));
}

function renderDays(days, current) {
  $("days").replaceChildren(...days.map((day, i) => {
    const label = i === 0 ? "Dernier" : shortDate(day);
    const button = el("button", { type: "button", textContent: label });
    button.dataset.day = day;
    if (day === current) button.setAttribute("aria-current", "date");
    if (unreadCount([app.digests.get(day)], app.read) > 0) {
      button.classList.add("has-unread");
      button.append(el("span", { className: "unread-mark", textContent: " (non lus)" }));
    }
    button.addEventListener("click", () => {
      renderToday(day);
      window.scrollTo(0, 0);
    });
    return button;
  }));
}

function alertDetails(alert) {
  const cves = (alert.cves ?? []).filter((cve) => /^CVE-\d{4}-\d{4,}$/.test(cve));
  const products = (alert.products ?? []).filter((product) => typeof product === "string" && product);
  if (cves.length === 0 && products.length === 0) return null;
  const list = el("dl");
  if (products.length > 0) {
    list.append(el("dt", { textContent: "Produits touchés" }), el("dd", { textContent: products.join(", ") }));
  }
  if (cves.length > 0) {
    const links = el("dd");
    cves.forEach((cve, i) => links.append(i > 0 ? ", " : "", safeLink(NVD + cve, cve)));
    list.append(el("dt", { textContent: cves.length > 1 ? "Failles" : "Faille" }), links);
  }
  list.append(el("dt", { textContent: "Avis d'origine" }), el("dd", {}, safeLink(alert.link, alert.source)));
  return el("details", { className: "sheet" }, el("summary", { textContent: "Fiche de l'alerte" }), list);
}

function alertCard(alert, day) {
  const extra = [];
  if (alert.action) {
    extra.push(el("p", { className: "todo" }, el("strong", { textContent: "Quoi faire : " }), alert.action));
  }
  const details = alertDetails(alert);
  if (details) extra.push(details);
  const card = entryCard({ ...alert, day }, { extra });
  card.classList.add("alert");
  if (alert.severity) card.prepend(el("p", { className: "severity", textContent: alert.severity }));
  return card;
}

function renderSection(group, day, isLatest) {
  const section = el("section", { className: "section" });
  section.style.setProperty("--accent", group.color < 0 ? "var(--muted)" : `var(--c${group.color})`);
  section.append(el("h2", { textContent: group.label }));
  if (group.entries.length === 0) {
    const nothing = isLatest ? "Rien de marquant aujourd'hui." : "Rien de marquant ce jour-là.";
    section.append(el("p", { className: "empty", textContent: nothing }));
  } else {
    section.append(el("ul", {}, ...group.entries.map((entry) => entryCard({ ...entry, category: group.id, day }))));
  }
  return section;
}

function notices(digest, isLatest) {
  const lines = [];
  const ageHours = (Date.now() - new Date(digest.generated_at).getTime()) / 36e5;
  if (isLatest && ageHours > STALE_HOURS) {
    lines.push(`Dernière vérification : ${longDate(digest.date)}. Les suivantes ne sont pas arrivées : regarde l'onglet Actions du dépôt GitHub.`);
  }
  const late = isLatest ? olderUnreadAlerts([...app.digests.values()], app.read) : 0;
  if (late > 0) {
    lines.push(`${late} alerte${late > 1 ? "s" : ""} non lue${late > 1 ? "s" : ""} les jours précédents : touche un jour marqué d'un point, en haut.`);
  }
  if (!digest.ai) lines.push("Le résumé automatique n'a pas pu être rédigé : les titres d'origine sont affichés.");
  return lines.join(" ");
}

function renderNews() {
  const count = unreadCount([...app.digests.values()], app.read);
  $("news").hidden = count === 0;
  $("news-count").textContent = count === 1 ? "1 nouveau" : `${count} nouveaux`;
}

function renderEmpty() {
  $("days").replaceChildren();
  $("date").textContent = "";
  $("status").classList.remove("has-alerts");
  $("status-line").textContent = "Pas encore de résumé";
  $("news").hidden = true;
  $("notice").hidden = false;
  $("notice").textContent = "Aucun résumé n'est disponible. Le premier arrive après la prochaine vérification automatique (toutes les 2 heures, de 7 h à 21 h).";
  $("alerts").replaceChildren();
  $("sections").replaceChildren();
  $("tip").hidden = true;
  $("failed").hidden = true;
}

export function renderToday(day = shown) {
  const days = (app.index.days ?? []).filter((d) => app.digests.has(d));
  if (days.length === 0) return renderEmpty();
  shown = days.includes(day) ? day : days[0];
  const digest = app.digests.get(shown);
  const isLatest = shown === days[0];
  const alerts = digest.alerts ?? [];

  renderDays(days, shown);
  $("date").textContent = longDate(digest.date);
  $("status").classList.toggle("has-alerts", alerts.length > 0);
  const calm = isLatest ? "Rien d'urgent aujourd'hui" : "Rien d'urgent ce jour-là";
  $("status-line").textContent = alerts.length === 0
    ? calm
    : `${alerts.length} alerte${alerts.length > 1 ? "s" : ""} à traiter`;
  renderNews();

  const text = notices(digest, isLatest);
  $("notice").hidden = !text;
  $("notice").textContent = text;

  $("alerts").replaceChildren(...alerts.map((alert) => alertCard(alert, shown)));
  $("sections").replaceChildren(
    ...groupSections(app.settings.categories, digest.sections).map((group) => renderSection(group, shown, isLatest)));

  const tip = digest.tip;
  $("tip").hidden = !tip;
  if (tip) {
    $("tip-text").textContent = tip.text;
    const link = safeLink(tip.source_url, `Source : ${tip.source_name}`);
    link.id = "tip-link";
    $("tip-link").replaceWith(link);
  }

  const problems = [];
  const failed = digest.failed_sources ?? [];
  if (failed.length > 0) problems.push(`Sources indisponibles à la dernière vérification : ${failed.join(", ")}.`);
  problems.push(...(digest.warnings ?? []));
  $("failed").hidden = problems.length === 0;
  $("failed").textContent = problems.join(" ");
}

export function setupToday() {
  $("mark-all").addEventListener("click", () => {
    markRead(allLinks());
    renderToday();
  });
}

/** Counters only: called when an article is opened, without rebuilding the page. */
export function refreshToday() {
  renderNews();
  for (const button of $("days").children) {
    const unread = unreadCount([app.digests.get(button.dataset.day)], app.read) > 0;
    button.classList.toggle("has-unread", unread);
    button.querySelector(".unread-mark")?.toggleAttribute("hidden", !unread);
  }
}
