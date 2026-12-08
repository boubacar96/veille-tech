// Pure logic, no DOM: tested with `node --test tests/js`.

export function normalize(text) {
  return String(text ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
}

/** Every word of the query must appear in the title, summary or source. */
export function matches(entry, query, category) {
  if (category && entry.category !== category) return false;
  const haystack = normalize(`${entry.title ?? ""} ${entry.summary ?? ""} ${entry.source ?? ""}`);
  return normalize(query).split(/\s+/).filter(Boolean).every((word) => haystack.includes(word));
}

/** Alerts first, then each section's entries tagged with their category. */
export function digestEntries(digest) {
  const out = (digest?.alerts ?? []).map((entry) => ({ ...entry, alert: true }));
  for (const [category, entries] of Object.entries(digest?.sections ?? {})) {
    for (const entry of entries ?? []) out.push({ ...entry, category });
  }
  return out;
}

export function unreadCount(digests, readLinks) {
  const unread = new Set();
  for (const digest of digests) {
    for (const entry of digestEntries(digest)) {
      if (!readLinks.has(entry.link)) unread.add(entry.link);
    }
  }
  return unread.size;
}

/** Unread alerts of the days before the latest one: found late the evening before, for instance. */
export function olderUnreadAlerts(digests, readLinks) {
  const unread = new Set();
  for (const digest of digests.slice(1)) {
    for (const alert of digest?.alerts ?? []) {
      if (!readLinks.has(alert.link)) unread.add(alert.link);
    }
  }
  return unread.size;
}

/** Data loaded more than 5 minutes ago is fetched again when the app comes back to the front. */
export function isStale(loadedAt, now) {
  return now - loadedAt > 5 * 60 * 1000;
}

export function categoryLabel(categories, id) {
  const found = (categories ?? []).find((category) => category.id === id);
  if (!found) return "Autres";
  return found.emoji ? `${found.emoji} ${found.name}` : found.name;
}

/**
 * Sections in the user's order. A category deleted since the digest was written
 * keeps its articles, grouped under « Autres » : nothing silently disappears.
 */
export function groupSections(categories, sections) {
  const known = categories ?? [];
  const all = sections ?? {};
  const groups = [];
  known.forEach((category, index) => {
    const entries = all[category.id] ?? [];
    if (category.followed || entries.length > 0) {
      groups.push({ id: category.id, label: categoryLabel(known, category.id), entries, color: index % 6 });
    }
  });
  const ids = new Set(known.map((category) => category.id));
  const orphans = Object.keys(all).filter((id) => !ids.has(id)).flatMap((id) => all[id] ?? []);
  if (orphans.length > 0) groups.push({ id: "", label: "Autres", entries: orphans, color: -1 });
  return groups;
}

export function isSafeUrl(url) {
  return typeof url === "string" && /^https?:\/\/[^\s/]/i.test(url);
}

/* Settings edits. Each returns a new settings object and throws an Error whose
   message, in French, is shown to the user. The Python program validates the
   same rules again (veille/settings.py): keep both in step. */

const MAX_CATEGORIES = 30;
const MAX_SOURCES = 100;

function tidy(text) {
  return String(text ?? "").split(/\s+/).filter(Boolean).join(" ");
}

function checkName(name, limit) {
  if (!name) throw new Error("Donne un nom.");
  if (name.length > limit) throw new Error(`Le nom dépasse ${limit} caractères.`);
}

function checkEmoji(emoji) {
  if (emoji.length > 8) throw new Error("Un seul emoji, s'il te plaît.");
}

export function slug(name) {
  const id = normalize(name).replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 26).replace(/-+$/, "");
  return id || "rubrique";
}

export function addCategory(settings, name, emoji) {
  const clean = tidy(name);
  const icon = tidy(emoji);
  checkName(clean, 40);
  checkEmoji(icon);
  if (settings.categories.length >= MAX_CATEGORIES) throw new Error(`Pas plus de ${MAX_CATEGORIES} rubriques.`);
  const taken = new Set(settings.categories.map((category) => category.id));
  const root = slug(clean);
  let id = root;
  for (let n = 2; taken.has(id); n += 1) id = `${root}-${n}`;
  return { ...settings, categories: [...settings.categories, { id, name: clean, emoji: icon, followed: true }] };
}

export function updateCategory(settings, id, changes) {
  return {
    ...settings,
    categories: settings.categories.map((category) => {
      if (category.id !== id) return category;
      const next = { ...category };
      if ("name" in changes) {
        next.name = tidy(changes.name);
        checkName(next.name, 40);
      }
      if ("emoji" in changes) {
        next.emoji = tidy(changes.emoji);
        checkEmoji(next.emoji);
      }
      if ("followed" in changes) next.followed = Boolean(changes.followed);
      return next;
    }),
  };
}

export function removeCategory(settings, id, moveTo) {
  if (settings.categories.length <= 1) throw new Error("Impossible de supprimer la dernière rubrique.");
  if (moveTo === id || !settings.categories.some((category) => category.id === moveTo)) {
    throw new Error("Choisis une rubrique de destination pour ses sources.");
  }
  return {
    ...settings,
    categories: settings.categories.filter((category) => category.id !== id),
    sources: settings.sources.map((source) => (source.category === id ? { ...source, category: moveTo } : source)),
  };
}

export function moveCategory(settings, id, delta) {
  const from = settings.categories.findIndex((category) => category.id === id);
  const to = from + delta;
  if (from < 0 || to < 0 || to >= settings.categories.length) return settings;
  const categories = [...settings.categories];
  categories.splice(to, 0, ...categories.splice(from, 1));
  return { ...settings, categories };
}

export function addSource(settings, name, url, category) {
  const clean = tidy(name);
  const address = String(url ?? "").trim();
  checkName(clean, 60);
  if (!isSafeUrl(address) || address.length > 500) throw new Error("L'adresse doit commencer par http:// ou https://.");
  if (settings.sources.some((source) => source.url === address)) throw new Error("Cette source est déjà dans la liste.");
  if (!settings.categories.some((c) => c.id === category)) throw new Error("Choisis une rubrique pour cette source.");
  if (settings.sources.length >= MAX_SOURCES) throw new Error(`Pas plus de ${MAX_SOURCES} sources.`);
  return { ...settings, sources: [...settings.sources, { name: clean, url: address, category, kind: "news" }] };
}

export function removeSource(settings, url) {
  return { ...settings, sources: settings.sources.filter((source) => source.url !== url) };
}

export function setNotifications(settings, { mode, start, end }) {
  if (!["alerts", "all"].includes(mode)) throw new Error("Mode de notification inconnu.");
  if (![start, end].every((hour) => Number.isInteger(hour) && hour >= 7 && hour <= 21)) {
    throw new Error("Les heures vont de 7 h à 21 h.");
  }
  if (start > end) throw new Error("Le début doit être avant la fin.");
  if (start === end && start % 2 === 0) {
    throw new Error("Aucune vérification n'a lieu à cette heure-là : elles passent à 7 h, 9 h, 11 h… Élargis la plage.");
  }
  return { ...settings, notifications: { mode, start, end } };
}
