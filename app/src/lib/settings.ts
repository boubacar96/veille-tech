/* Settings edits. Each returns a new settings object and throws an Error whose
   message, in French, is shown to the user. The server validates the same rules
   again (veille/settings.py): keep both in step. */
import { isSafeUrl, normalize } from "./logic";
import type { Notifications, Settings } from "./types";

const MAX_CATEGORIES = 30;
const MAX_SOURCES = 100;

function tidy(text: unknown): string {
  return String(text ?? "").split(/\s+/).filter(Boolean).join(" ");
}

function checkName(name: string, limit: number): void {
  if (!name) throw new Error("Donne un nom.");
  if (name.length > limit) throw new Error(`Le nom dépasse ${limit} caractères.`);
}

function checkEmoji(emoji: string): void {
  if (emoji.length > 8) throw new Error("Un seul emoji, s'il te plaît.");
}

export function slug(name: string): string {
  const id = normalize(name).replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 26).replace(/-+$/, "");
  return id || "rubrique";
}

export function addCategory(settings: Settings, name: string, emoji: string): Settings {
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

export function updateCategory(settings: Settings, id: string,
  changes: { name?: string; emoji?: string; followed?: boolean }): Settings {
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

export function removeCategory(settings: Settings, id: string, moveTo: string): Settings {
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

export function moveCategory(settings: Settings, id: string, delta: number): Settings {
  const from = settings.categories.findIndex((category) => category.id === id);
  const to = from + delta;
  if (from < 0 || to < 0 || to >= settings.categories.length) return settings;
  const categories = [...settings.categories];
  categories.splice(to, 0, ...categories.splice(from, 1));
  return { ...settings, categories };
}

export function addSource(settings: Settings, name: string, url: string, category: string): Settings {
  const clean = tidy(name);
  const address = String(url ?? "").trim();
  checkName(clean, 60);
  if (!isSafeUrl(address) || address.length > 500) throw new Error("L'adresse doit commencer par http:// ou https://.");
  if (settings.sources.some((source) => source.url === address)) throw new Error("Cette source est déjà dans la liste.");
  if (!settings.categories.some((c) => c.id === category)) throw new Error("Choisis une rubrique pour cette source.");
  if (settings.sources.length >= MAX_SOURCES) throw new Error(`Pas plus de ${MAX_SOURCES} sources.`);
  return { ...settings, sources: [...settings.sources, { name: clean, url: address, category, kind: "news" }] };
}

export function removeSource(settings: Settings, url: string): Settings {
  return { ...settings, sources: settings.sources.filter((source) => source.url !== url) };
}

export function setNotifications(settings: Settings, { mode, start, end }: Notifications | { mode: string; start: number; end: number }): Settings {
  if (mode !== "alerts" && mode !== "all") throw new Error("Mode de notification inconnu.");
  if (![start, end].every((hour) => Number.isInteger(hour) && hour >= 7 && hour <= 21)) {
    throw new Error("Les heures vont de 7 h à 21 h.");
  }
  if (start > end) throw new Error("Le début doit être avant la fin.");
  if (start === end && start % 2 === 0) {
    throw new Error("Aucune vérification n'a lieu à cette heure-là : elles passent à 7 h, 9 h, 11 h… Élargis la plage.");
  }
  return { ...settings, notifications: { mode, start, end } };
}

export function setFirstName(settings: Settings, name: string): Settings {
  const clean = tidy(name);
  if (clean.length > 40) throw new Error("Le prénom dépasse 40 caractères.");
  return { ...settings, profile: { first_name: clean } };
}
