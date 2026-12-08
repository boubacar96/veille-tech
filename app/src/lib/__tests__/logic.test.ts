import assert from "node:assert/strict";

import {
  categoryLabel, digestEntries, groupSections, isSafeUrl, isStale, normalize, olderUnreadAlerts, readAgainOnReturn, sortAlerts, unreadCount,
} from "../logic";

const CATEGORIES = [
  { id: "securite", name: "Sécurité", emoji: "🔐", followed: true },
  { id: "ia", name: "IA", emoji: "", followed: true },
  { id: "jeux", name: "Jeux", emoji: "🎮", followed: false },
];

test("normalize ignores case and accents", () => {
  assert.equal(normalize("Mise à JOUR Sécurité"), "mise a jour securite");
  assert.equal(normalize(undefined), "");
});

test("unreadCount counts each unread link once over all days", () => {
  const digests: any[] = [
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

test("olderUnreadAlerts counts unread alerts of the previous days", () => {
  const digests: any[] = [
    { alerts: [{ link: "https://today" }] },
    { alerts: [{ link: "https://late" }, { link: "https://seen" }], sections: { ia: [{ link: "https://x" }] } },
    { alerts: [{ link: "https://old" }] },
  ];
  assert.equal(olderUnreadAlerts(digests, new Set(["https://seen"])), 2);
  assert.equal(olderUnreadAlerts(digests.slice(0, 1), new Set()), 0);
  assert.equal(isStale(0, 6 * 60 * 1000), true);
  assert.equal(isStale(0, 4 * 60 * 1000), false);
});

test("readAgainOnReturn: stale, or gestures waiting, or offline", () => {
  assert.equal(readAgainOnReturn({ loadedAt: 0, now: 6 * 60 * 1000, waiting: 0, offline: false }), true);
  assert.equal(readAgainOnReturn({ loadedAt: 0, now: 60 * 1000, waiting: 0, offline: false }), false);
  assert.equal(readAgainOnReturn({ loadedAt: 0, now: 60 * 1000, waiting: 2, offline: false }), true);
  assert.equal(readAgainOnReturn({ loadedAt: 0, now: 60 * 1000, waiting: 0, offline: true }), true);
});

test("sortAlerts treated last", () => {
  const alerts = [{ link: "https://a" }, { link: "https://b" }, { link: "https://c" }, { link: "https://d" }];
  assert.deepEqual(sortAlerts(alerts, new Set(["https://a", "https://c"])).map((a) => a.link),
    ["https://b", "https://d", "https://a", "https://c"]);
  assert.deepEqual(sortAlerts(alerts, new Set()).map((a) => a.link), alerts.map((a) => a.link));
  assert.equal(alerts[0].link, "https://a"); // the original is untouched
});
