import assert from "node:assert/strict";
import { test } from "node:test";

import {
  categoryLabel, digestEntries, groupSections, isSafeUrl, matches, normalize, unreadCount,
} from "../../web/js/logic.js";

const CATEGORIES = [
  { id: "securite", name: "Sécurité", emoji: "🔐", followed: true },
  { id: "ia", name: "IA", emoji: "", followed: true },
  { id: "jeux", name: "Jeux", emoji: "🎮", followed: false },
];

test("normalize ignores case and accents", () => {
  assert.equal(normalize("Mise à JOUR Sécurité"), "mise a jour securite");
  assert.equal(normalize(undefined), "");
});

test("matches ignores accents and needs every word", () => {
  const entry = { title: "Mise à jour Sécurité", summary: "Correctif Exchange", source: "CERT-FR", category: "securite" };
  assert.equal(matches(entry, "securite", ""), true);
  assert.equal(matches(entry, "  EXCHANGE   sécurité ", ""), true);
  assert.equal(matches(entry, "cert-fr", ""), true);
  assert.equal(matches(entry, "exchange linux", ""), false);
  assert.equal(matches(entry, "", ""), true);
});

test("matches filters by category", () => {
  const entry = { title: "Nouveau modèle", category: "ia" };
  assert.equal(matches(entry, "modele", "ia"), true);
  assert.equal(matches(entry, "modele", "securite"), false);
  assert.equal(matches(entry, "", "ia"), true);
});

test("unreadCount counts each unread link once over all days", () => {
  const digests = [
    { alerts: [{ link: "https://a" }], sections: { ia: [{ link: "https://b" }, { link: "https://c" }] } },
    { alerts: [{ link: "https://a" }], sections: { ia: [{ link: "https://d" }] } },
    { sections: null },
  ];
  assert.equal(unreadCount(digests, new Set(["https://b"])), 3);
  assert.equal(unreadCount(digests, new Set()), 4);
  assert.equal(unreadCount([], new Set()), 0);
});

test("digestEntries tags entries with their category and alerts", () => {
  const entries = digestEntries({ alerts: [{ link: "https://a" }], sections: { ia: [{ link: "https://b" }] } });
  assert.deepEqual(entries, [{ link: "https://a", alert: true }, { link: "https://b", category: "ia" }]);
});

test("categoryLabel falls back to Autres", () => {
  assert.equal(categoryLabel(CATEGORIES, "securite"), "🔐 Sécurité");
  assert.equal(categoryLabel(CATEGORIES, "ia"), "IA");
  assert.equal(categoryLabel(CATEGORIES, "supprimee"), "Autres");
  assert.equal(categoryLabel(undefined, "x"), "Autres");
});

test("groupSections follows the user's order and keeps orphans under Autres", () => {
  const groups = groupSections(CATEGORIES, {
    ia: [{ link: "https://b" }],
    supprimee: [{ link: "https://x" }],
    ancienne: [{ link: "https://y" }],
    jeux: [],
  });
  assert.deepEqual(groups.map((g) => [g.id, g.label, g.entries.length]), [
    ["securite", "🔐 Sécurité", 0],
    ["ia", "IA", 1],
    ["", "Autres", 2],
  ]);
  assert.deepEqual(groupSections(CATEGORIES, { jeux: [{ link: "https://j" }] }).map((g) => g.id),
    ["securite", "ia", "jeux"]);
  assert.deepEqual(groupSections([], undefined), []);
});

test("isSafeUrl accepts only http and https", () => {
  assert.equal(isSafeUrl("https://example.org/a"), true);
  assert.equal(isSafeUrl("HTTP://example.org"), true);
  assert.equal(isSafeUrl("javascript:alert(1)"), false);
  assert.equal(isSafeUrl(" https://example.org"), false);
  assert.equal(isSafeUrl("data:text/html,x"), false);
  assert.equal(isSafeUrl(null), false);
});

test("olderUnreadAlerts counts unread alerts of the previous days", async () => {
  const { olderUnreadAlerts, isStale } = await import("../../web/js/logic.js");
  const digests = [
    { alerts: [{ link: "https://today" }] },
    { alerts: [{ link: "https://late" }, { link: "https://seen" }], sections: { ia: [{ link: "https://x" }] } },
    { alerts: [{ link: "https://old" }] },
  ];
  assert.equal(olderUnreadAlerts(digests, new Set(["https://seen"])), 2);
  assert.equal(olderUnreadAlerts(digests.slice(0, 1), new Set()), 0);
  assert.equal(isStale(0, 6 * 60 * 1000), true);
  assert.equal(isStale(0, 4 * 60 * 1000), false);
});
