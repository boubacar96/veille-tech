// Screen « Réglages » : categories, sources and notification hours, shared with
// the program through config/settings.json on GitHub. Without a token the
// screen is read-only and says what to do.
import {
  ConflictError, TokenError, loadSettings, repoFromLocation, saveSettings,
} from "./github.js";
import {
  addCategory, addSource, categoryLabel, moveCategory, removeCategory, removeSource, setNotifications,
  updateCategory,
} from "./logic.js";
import { $, app, el, getJSON, toast } from "./ui.js";

const TOKEN_KEY = "veille.token";
const REPO_KEY = "veille.repo";
const NEW_TOKEN = "https://github.com/settings/personal-access-tokens/new";
const HOURS = Array.from({ length: 15 }, (_, i) => i + 7);

const state = {
  draft: null, // settings being edited
  sha: null, // version read from GitHub: null means read-only
  dirty: false,
  removing: null, // id of the category whose deletion is being confirmed
  message: "",
};

/* Where and with what to write */

function repo() {
  const found = repoFromLocation(location);
  if (found) return found;
  const [owner, name] = (localStorage.getItem(REPO_KEY) ?? "").split("/");
  return owner && name ? { owner, repo: name } : null;
}

const token = () => localStorage.getItem(TOKEN_KEY) ?? "";
const editable = () => state.sha !== null;

async function pull() {
  const loaded = await loadSettings((url, options) => fetch(url, options), repo(), token());
  if (!Array.isArray(loaded.settings?.categories) || !Array.isArray(loaded.settings?.sources)) {
    throw new Error("fichier illisible");
  }
  state.draft = { notifications: { mode: "alerts", start: 7, end: 21 }, ...loaded.settings };
  state.sha = loaded.sha;
  state.dirty = false;
  state.removing = null;
}

function readOnly(message) {
  state.draft = structuredClone(app.settings);
  state.sha = null;
  state.dirty = false;
  state.message = message;
}

function explain(error) {
  if (error instanceof TokenError) {
    return "GitHub refuse le jeton : il a expiré, ou il n'a pas le droit d'écrire le contenu de ce dépôt. Crée-en un nouveau et enregistre-le ici.";
  }
  if (error instanceof TypeError) return "Connexion à GitHub impossible : vérifie ta connexion et réessaie.";
  return "GitHub n'a pas pu répondre correctement. Réessaie dans un moment.";
}

/* Edits */

function apply(change) {
  try {
    state.draft = change(state.draft);
    state.dirty = true;
    state.message = "Modifications non enregistrées.";
  } catch (error) {
    toast(error.message);
    return false;
  } finally {
    render();
  }
  return true;
}

async function save() {
  $("settings-save").disabled = true;
  state.message = "Enregistrement…";
  renderStatus();
  try {
    const saved = await saveSettings((url, options) => fetch(url, options), repo(), token(), state.draft, state.sha);
    state.sha = saved.sha;
    state.dirty = false;
    state.message = "Enregistré : pris en compte à la prochaine vérification (toutes les 2 heures).";
    app.settings = structuredClone(state.draft);
  } catch (error) {
    if (error instanceof ConflictError) {
      try {
        await pull();
        state.message = "Les réglages ont changé ailleurs : tes modifications n'ont pas été enregistrées. Refais-les, puis enregistre.";
      } catch (again) {
        state.message = explain(again);
      }
    } else {
      state.message = explain(error);
    }
  }
  render();
}

/* Panels */

function button(text, onClick, className = "act") {
  const node = el("button", { type: "button", className, textContent: text });
  node.addEventListener("click", onClick);
  return node;
}

function field(labelText, control) {
  const label = el("label", { textContent: labelText });
  label.append(control);
  return label;
}

function categorySelect(selected, exclude = "") {
  const select = el("select");
  for (const category of state.draft.categories) {
    if (category.id === exclude) continue;
    select.append(el("option", { value: category.id, textContent: categoryLabel(state.draft.categories, category.id) }));
  }
  if (selected) select.value = selected;
  return select;
}

function tokenPanel() {
  const panel = el("section", { className: "panel" }, el("h2", { textContent: "Enregistrement des réglages" }));
  if (!repoFromLocation(location)) {
    const input = el("input", { type: "text", value: localStorage.getItem(REPO_KEY) ?? "", autocomplete: "off",
      placeholder: "proprietaire/depot" });
    input.addEventListener("change", () => {
      localStorage.setItem(REPO_KEY, input.value.trim());
      openSettings(true);
    });
    panel.append(field("Dépôt GitHub de l'application", input));
  }
  if (token()) {
    panel.append(
      el("p", { textContent: "Un jeton GitHub est enregistré sur ce téléphone. Il n'est envoyé qu'à GitHub." }),
      button("Oublier le jeton", () => {
        localStorage.removeItem(TOKEN_KEY);
        openSettings(true);
      }, "button"));
    return panel;
  }
  const input = el("input", { type: "password", autocomplete: "off", spellcheck: false });
  const form = el("form", {},
    el("p", { textContent: "Pour modifier tes rubriques et tes sources depuis le téléphone, l'application a besoin d'un jeton GitHub limité à ce dépôt, avec le droit « Contents : Read and write ». Il reste sur ce téléphone." }),
    el("p", {}, el("a", { href: NEW_TOKEN, target: "_blank", rel: "noopener noreferrer", textContent: "Créer un jeton sur GitHub" })),
    field("Jeton GitHub", input),
    el("p", {}, el("button", { type: "submit", className: "button primary", textContent: "Enregistrer le jeton" })));
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const value = input.value.trim();
    input.value = "";
    if (!value) return;
    if (!repo()) {
      toast("Indique d'abord le dépôt GitHub de l'application.");
      return;
    }
    localStorage.setItem(TOKEN_KEY, value);
    try {
      await pull();
      state.message = "Jeton accepté : tu peux modifier tes réglages.";
    } catch (error) {
      localStorage.removeItem(TOKEN_KEY); // a token that does not work is not kept
      readOnly(explain(error));
    }
    render();
  });
  panel.append(form);
  return panel;
}

function categoryRow(category, index) {
  const row = el("li", { className: "row" });
  const followed = el("input", { type: "checkbox", checked: category.followed });
  followed.addEventListener("change", () => apply((s) => updateCategory(s, category.id, { followed: followed.checked })));
  const emoji = el("input", { type: "text", className: "emoji", value: category.emoji, maxLength: 8 });
  emoji.setAttribute("aria-label", `Emoji de ${category.name}`);
  emoji.addEventListener("change", () => apply((s) => updateCategory(s, category.id, { emoji: emoji.value })));
  const name = el("input", { type: "text", value: category.name, maxLength: 40 });
  name.setAttribute("aria-label", `Nom de la rubrique ${category.name}`);
  name.addEventListener("change", () => apply((s) => updateCategory(s, category.id, { name: name.value })));
  const follow = el("label", { className: "check" }, followed, "Suivie");

  const up = button("Monter", () => apply((s) => moveCategory(s, category.id, -1)));
  up.disabled = index === 0;
  const down = button("Descendre", () => apply((s) => moveCategory(s, category.id, 1)));
  down.disabled = index === state.draft.categories.length - 1;
  const remove = button("Supprimer", () => {
    state.removing = category.id;
    render();
  });
  remove.disabled = state.draft.categories.length <= 1;
  row.append(el("div", { className: "row-main" }, emoji, name), el("div", { className: "row-acts" }, follow, up, down, remove));

  if (state.removing === category.id) {
    const count = state.draft.sources.filter((source) => source.category === category.id).length;
    const target = categorySelect("", category.id);
    const confirm = el("div", { className: "confirm" },
      field(count > 0 ? `Renvoyer ses ${count} source${count > 1 ? "s" : ""} vers` : "Rubrique de remplacement", target),
      el("p", { textContent: "Ses anciens articles resteront visibles sous « Autres »." }),
      button("Confirmer la suppression", () => {
        state.removing = null;
        apply((s) => removeCategory(s, category.id, target.value));
      }, "button"),
      button("Annuler", () => {
        state.removing = null;
        render();
      }));
    row.append(confirm);
  }
  return row;
}

function categoriesPanel() {
  const name = el("input", { type: "text", maxLength: 40 });
  const emoji = el("input", { type: "text", className: "emoji", maxLength: 8 });
  const form = el("form", { className: "add" },
    el("h3", { textContent: "Nouvelle rubrique" }),
    field("Nom", name), field("Emoji (facultatif)", emoji),
    el("p", {}, el("button", { type: "submit", className: "button", textContent: "Ajouter la rubrique" })));
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    apply((s) => addCategory(s, name.value, emoji.value));
  });
  return el("section", { className: "panel" },
    el("h2", { textContent: "Rubriques" }),
    el("p", { className: "hint", textContent: "Une rubrique non suivie n'est plus collectée. Les alertes CERT-FR et CISA arrivent toujours." }),
    el("ul", { className: "rows" }, ...state.draft.categories.map(categoryRow)),
    form);
}

/** Tries to read the feed from the phone. Most sites forbid it: the program will check instead. */
async function probe(url) {
  try {
    const response = await fetch(url, { cache: "no-store", credentials: "omit", referrerPolicy: "no-referrer" });
    if (!response.ok) return "unknown";
    return /<(rss|feed|rdf:RDF)[\s>]/i.test((await response.text()).slice(0, 4000)) ? "valid" : "not-a-feed";
  } catch {
    return "unknown";
  }
}

function sourcesPanel() {
  const failed = new Set(app.digests.get(app.index.days?.[0])?.failed_sources ?? []);
  const panel = el("section", { className: "panel" },
    el("h2", { textContent: "Sources" }),
    el("p", { className: "hint", textContent: "Cette liste est publique, comme le dépôt : n'y mets aucune adresse interne à ton entreprise." }));

  for (const category of state.draft.categories) {
    const sources = state.draft.sources.filter((source) => source.category === category.id);
    if (sources.length === 0) continue;
    panel.append(el("h3", { textContent: categoryLabel(state.draft.categories, category.id) }),
      el("ul", { className: "rows" }, ...sources.map((source) => {
        let host = source.url;
        try {
          host = new URL(source.url).hostname;
        } catch {
          // shown as typed
        }
        const title = el("div", { className: "row-main" }, el("strong", { textContent: source.name }));
        if (failed.has(source.name)) title.append(el("span", { className: "down", textContent: "en panne" }));
        return el("li", { className: "row" }, title,
          el("div", { className: "row-acts" }, el("span", { className: "source", textContent: host }),
            button("Supprimer", () => apply((s) => removeSource(s, source.url)))));
      })));
  }

  const name = el("input", { type: "text", maxLength: 60 });
  const url = el("input", { type: "url", inputMode: "url", placeholder: "https://exemple.fr/feed", autocomplete: "off" });
  const category = categorySelect();
  const form = el("form", { className: "add" },
    el("h3", { textContent: "Nouvelle source" }),
    field("Nom", name), field("Adresse du flux RSS", url), field("Rubrique", category),
    el("p", {}, el("button", { type: "submit", className: "button", textContent: "Ajouter la source" })));
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const address = url.value.trim();
    try {
      addSource(state.draft, name.value, address, category.value); // refuse before going on the network
    } catch (error) {
      toast(error.message);
      return;
    }
    const [label, chosen] = [name.value, category.value];
    const result = await probe(address);
    if (result === "not-a-feed") {
      toast("Cette adresse répond, mais ce n'est pas un flux RSS. Cherche le lien « RSS » ou « feed » du site.");
      return;
    }
    if (apply((s) => addSource(s, label, address, chosen))) {
      toast(result === "valid" ? "Flux valide, source ajoutée." : "Source ajoutée : elle sera vérifiée au prochain passage.");
    }
  });
  panel.append(form);
  return panel;
}

function hourSelect(value, labelText, onChange) {
  const select = el("select");
  for (const hour of HOURS) select.append(el("option", { value: String(hour), textContent: `${hour} h` }));
  select.value = String(value);
  select.addEventListener("change", onChange);
  return [select, field(labelText, select)];
}

function notificationsPanel() {
  const prefs = state.draft.notifications;
  const mode = el("select", {},
    el("option", { value: "alerts", textContent: "Alertes seulement" }),
    el("option", { value: "all", textContent: "Tout : alertes et nouveaux articles" }));
  mode.value = prefs.mode;
  const change = () => apply((s) => setNotifications(s, {
    mode: mode.value, start: Number(start.value), end: Number(end.value),
  }));
  mode.addEventListener("change", change);
  const [start, startField] = hourSelect(prefs.start, "Pas avant", change);
  const [end, endField] = hourSelect(prefs.end, "Pas après", change);
  return el("section", { className: "panel" },
    el("h2", { textContent: "Notifications" }),
    el("p", { className: "hint", textContent: "Le résumé arrive à la première vérification de la plage, puis une notification seulement s'il y a du nouveau. Une alerte trouvée hors plage attend la vérification suivante." }),
    field("Me prévenir pour", mode), startField, endField);
}

function renderStatus() {
  $("settings-status").textContent = state.message;
  $("settings-save").disabled = !editable() || !state.dirty;
}

function render() {
  if (!state.draft) return;
  const editing = el("fieldset", { className: "editing", disabled: !editable() },
    categoriesPanel(), sourcesPanel(), notificationsPanel());
  $("settings-body").replaceChildren(tokenPanel(), editing);
  $("settings-bar").hidden = false;
  renderStatus();
}

export async function openSettings(reload = false) {
  if (state.dirty && !reload) return render(); // unsaved edits survive a tab change
  if (!token() || !repo()) {
    readOnly(token() ? "Indique le dépôt GitHub de l'application pour modifier les réglages."
      : "Lecture seule : enregistre un jeton GitHub en haut de cet écran pour modifier tes réglages.");
    return render();
  }
  state.message = "Lecture des réglages sur GitHub…";
  if (!state.draft) readOnly(state.message);
  render();
  try {
    await pull();
    state.message = "";
  } catch (error) {
    readOnly(explain(error));
  }
  render();
}

export function setupSettings() {
  $("settings-save").addEventListener("click", save);
}

/* Notifications on this phone (the subscription is copied once into a GitHub secret) */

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
