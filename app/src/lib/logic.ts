// Pure logic, no React: tested with Jest.
import type { Category, Digest, Entry } from "./types";

export function normalize(text: unknown): string {
  return String(text ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
}

/** Alerts first, then each section's entries tagged with their category. */
export function digestEntries(digest: Digest | null | undefined): Entry[] {
  const out: Entry[] = (digest?.alerts ?? []).map((entry) => ({ ...entry, alert: true }));
  for (const [category, entries] of Object.entries(digest?.sections ?? {})) {
    for (const entry of entries ?? []) out.push({ ...entry, category });
  }
  return out;
}

export function unreadCount(digests: (Digest | null | undefined)[], readLinks: Set<string>): number {
  const unread = new Set<string>();
  for (const digest of digests) {
    for (const entry of digestEntries(digest)) {
      if (!readLinks.has(entry.link)) unread.add(entry.link);
    }
  }
  return unread.size;
}

/** Unread alerts of the days before the latest one: found late the evening before, for instance. */
export function olderUnreadAlerts(digests: (Digest | null | undefined)[], readLinks: Set<string>): number {
  const unread = new Set<string>();
  for (const digest of digests.slice(1)) {
    for (const alert of digest?.alerts ?? []) {
      if (!readLinks.has(alert.link)) unread.add(alert.link);
    }
  }
  return unread.size;
}

/** Data loaded more than 5 minutes ago is fetched again when the app comes back to the front. */
export function isStale(loadedAt: number, now: number): boolean {
  return now - loadedAt > 5 * 60 * 1000;
}

/** Back in front: read again when the copy is old, gestures wait to be sent, or the server was out of reach. */
export function readAgainOnReturn(o: { loadedAt: number; now: number; waiting: number; offline: boolean }): boolean {
  return o.waiting > 0 || o.offline || isStale(o.loadedAt, o.now);
}

export function categoryLabel(categories: Category[] | null | undefined, id: string): string {
  const found = (categories ?? []).find((category) => category.id === id);
  if (!found) return "Autres";
  return found.emoji ? `${found.emoji} ${found.name}` : found.name;
}

export type Group = { id: string; label: string; entries: Entry[]; color: number };

/**
 * Sections in the user's order. A category deleted since the digest was written
 * keeps its articles, grouped under « Autres » : nothing silently disappears.
 */
export function groupSections(categories: Category[] | null | undefined,
  sections: Record<string, Entry[] | undefined> | null | undefined): Group[] {
  const known = categories ?? [];
  const all = sections ?? {};
  const groups: Group[] = [];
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

export function isSafeUrl(url: unknown): url is string {
  return typeof url === "string" && /^https?:\/\/[^\s/]/i.test(url);
}

/** Alerts still to handle first; treated ones go to the bottom, each group keeping its order. */
export function sortAlerts<T extends { link: string }>(alerts: T[], treated: Set<string>): T[] {
  return [...alerts.filter((a) => !treated.has(a.link)), ...alerts.filter((a) => treated.has(a.link))];
}
