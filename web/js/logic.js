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
