import assert from "node:assert/strict";

import {
  addCategory, addSource, moveCategory, removeCategory, removeSource, setNotifications, slug, setFirstName, updateCategory,
} from "../settings";
import type { Settings } from "../types";

const base = (): Settings => ({
  version: 1,
  categories: [
    { id: "securite", name: "Sécurité", emoji: "🔐", followed: true },
    { id: "ia", name: "IA", emoji: "🤖", followed: true },
  ],
  sources: [
    { name: "CERT-FR", url: "https://cert.example/feed", category: "securite", kind: "certfr_alert" },
    { name: "Blog IA", url: "https://ia.example/rss", category: "ia", kind: "news" },
  ],
  notifications: { mode: "alerts", start: 7, end: 21 },
  profile: { first_name: "" },
});

test("slug makes an id the program accepts", () => {
  assert.equal(slug("Jeux Vidéo & Rétro !"), "jeux-video-retro");
  assert.equal(slug("🎮"), "rubrique");
  assert.match(slug("x".repeat(80)), /^[a-z0-9-]{1,30}$/);
});

test("addCategory appends, and suffixes a duplicate id", () => {
  const before = base();
  let s = addCategory(before, "  Jeux vidéo ", "🎮");
  assert.deepEqual(s.categories[2], { id: "jeux-video", name: "Jeux vidéo", emoji: "🎮", followed: true });
  assert.equal(before.categories.length, 2); // the original is untouched
  s = addCategory(s, "Jeux Video", "");
  assert.equal(s.categories[3].id, "jeux-video-2");
  s = addCategory(s, "jeux-vidéo", "");
  assert.equal(s.categories[4].id, "jeux-video-3");
  assert.throws(() => addCategory(base(), "   ", ""), /nom/);
  assert.throws(() => addCategory(base(), "x".repeat(41), ""), /40/);
  const full = base();
  for (let i = 0; i < 28; i += 1) full.categories.push({ id: `c${i}`, name: `C${i}`, emoji: "", followed: true });
  assert.throws(() => addCategory(full, "Une de trop", ""), /30/);
});

test("removeCategory sends its sources elsewhere and refuses the last one", () => {
  const s = removeCategory(base(), "ia", "securite");
  assert.deepEqual(s.categories.map((c) => c.id), ["securite"]);
  assert.deepEqual(s.sources.map((x) => x.category), ["securite", "securite"]);
  assert.throws(() => removeCategory(s, "securite", "securite"), /dernière/);
  assert.throws(() => removeCategory(base(), "ia", "inconnue"), /destination/);
  assert.throws(() => removeCategory(base(), "ia", "ia"), /destination/);
});

test("moveCategory reorders within bounds", () => {
  assert.deepEqual(moveCategory(base(), "ia", -1).categories.map((c) => c.id), ["ia", "securite"]);
  assert.deepEqual(moveCategory(base(), "ia", 1).categories.map((c) => c.id), ["securite", "ia"]);
  assert.deepEqual(moveCategory(base(), "securite", -1).categories.map((c) => c.id), ["securite", "ia"]);
});

test("updateCategory renames without changing the id", () => {
  const s = updateCategory(base(), "ia", { name: "Intelligence artificielle", followed: false });
  assert.deepEqual(s.categories[1], { id: "ia", name: "Intelligence artificielle", emoji: "🤖", followed: false });
  assert.throws(() => updateCategory(base(), "ia", { name: "" }), /nom/);
  assert.throws(() => updateCategory(base(), "ia", { emoji: "x".repeat(9) }), /emoji/i);
});

test("addSource refuses a bad or duplicate address", () => {
  const s = addSource(base(), " Korben ", " https://korben.info/feed ", "ia");
  assert.deepEqual(s.sources[2], { name: "Korben", url: "https://korben.info/feed", category: "ia", kind: "news" });
  assert.throws(() => addSource(base(), "X", "ftp://x.example/feed", "ia"), /http/);
  assert.throws(() => addSource(base(), "X", "javascript:alert(1)", "ia"), /http/);
  assert.throws(() => addSource(base(), "Doublon", "https://ia.example/rss", "securite"), /déjà/);
  assert.throws(() => addSource(base(), "", "https://x.example/feed", "ia"), /nom/);
  assert.throws(() => addSource(base(), "X", "https://x.example/feed", "inconnue"), /rubrique/);
});

test("removeSource removes by address", () => {
  assert.deepEqual(removeSource(base(), "https://ia.example/rss").sources.map((x) => x.name), ["CERT-FR"]);
});

test("setNotifications keeps hours inside 7-21 and in order", () => {
  assert.deepEqual(setNotifications(base(), { mode: "all", start: 9, end: 19 }).notifications,
    { mode: "all", start: 9, end: 19 });
  assert.throws(() => setNotifications(base(), { mode: "all", start: 6, end: 19 }), /7 h/);
  assert.throws(() => setNotifications(base(), { mode: "all", start: 19, end: 9 }), /avant/);
  assert.throws(() => setNotifications(base(), { mode: "bruit", start: 9, end: 19 }));
});

test("setNotifications refuses hours where no check ever runs", () => {
  // Checks run at 7, 9, 11 ... 21 h: a window such as 8 h-8 h would never notify.
  assert.throws(() => setNotifications(base(), { mode: "alerts", start: 8, end: 8 }), /vérification/);
  assert.deepEqual(setNotifications(base(), { mode: "alerts", start: 8, end: 9 }).notifications,
    { mode: "alerts", start: 8, end: 9 });
});

test("setFirstName trims and limits to 40 characters", () => {
  assert.deepEqual(setFirstName(base(), "  Sam  ").profile, { first_name: "Sam" });
  assert.deepEqual(setFirstName(base(), "").profile, { first_name: "" });
  assert.throws(() => setFirstName(base(), "x".repeat(41)), /40/);
});
