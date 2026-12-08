import assert from "node:assert/strict";
import { test } from "node:test";

import {
  ConflictError, TokenError, decodeContent, encodeContent, loadSettings, repoFromLocation, saveSettings,
} from "../../web/js/github.js";

const REPO = { owner: "moi", repo: "veille" };
const SETTINGS = { version: 1, categories: [{ id: "securite", name: "Sécurité", emoji: "🔐", followed: true }] };

function fakeFetch(status, body = {}) {
  const calls = [];
  const fetch = async (url, options = {}) => {
    calls.push({ url, options });
    return { ok: status >= 200 && status < 300, status, json: async () => body };
  };
  return { fetch, calls };
}

test("repoFromLocation reads owner and repository from a Pages address", () => {
  assert.deepEqual(repoFromLocation({ hostname: "moi.github.io", pathname: "/veille/" }), REPO);
  assert.deepEqual(repoFromLocation({ hostname: "Moi.GitHub.io", pathname: "/veille/index.html" }),
    { owner: "Moi", repo: "veille" });
  assert.deepEqual(repoFromLocation({ hostname: "moi.github.io", pathname: "/" }),
    { owner: "moi", repo: "moi.github.io" });
  assert.equal(repoFromLocation({ hostname: "localhost", pathname: "/veille/" }), null);
  assert.equal(repoFromLocation({ hostname: "evil.github.io.example.com", pathname: "/x/" }), null);
});

test("content survives base64 with accents and emoji", () => {
  const text = JSON.stringify(SETTINGS);
  assert.equal(decodeContent(encodeContent(text)), text);
  assert.equal(encodeContent("é"), "w6k=");
  assert.equal(decodeContent("w6\nk=\n"), "é"); // GitHub wraps base64 lines
});

test("loadSettings sends the token only to api.github.com", async () => {
  const { fetch, calls } = fakeFetch(200, { sha: "abc", content: encodeContent(JSON.stringify(SETTINGS)) });
  assert.deepEqual(await loadSettings(fetch, REPO, "jeton"), { settings: SETTINGS, sha: "abc" });
  assert.equal(calls[0].url, "https://api.github.com/repos/moi/veille/contents/config/settings.json");
  assert.equal(calls[0].options.headers.Authorization, "Bearer jeton");
});

test("saveSettings puts the content with the sha it read", async () => {
  const { fetch, calls } = fakeFetch(200, { content: { sha: "def" } });
  assert.deepEqual(await saveSettings(fetch, REPO, "jeton", SETTINGS, "abc"), { sha: "def" });
  const { url, options } = calls[0];
  assert.equal(url, "https://api.github.com/repos/moi/veille/contents/config/settings.json");
  assert.equal(options.method, "PUT");
  assert.equal(options.headers.Authorization, "Bearer jeton");
  const body = JSON.parse(options.body);
  assert.equal(body.sha, "abc");
  assert.equal(body.message, "config: réglages depuis l'application");
  assert.deepEqual(JSON.parse(decodeContent(body.content)), SETTINGS);
});

test("a refused token and a concurrent change are told apart", async () => {
  for (const status of [401, 403, 404]) {
    await assert.rejects(loadSettings(fakeFetch(status).fetch, REPO, "x"), TokenError);
    await assert.rejects(saveSettings(fakeFetch(status).fetch, REPO, "x", SETTINGS, "abc"), TokenError);
  }
  for (const status of [409, 422]) {
    await assert.rejects(saveSettings(fakeFetch(status).fetch, REPO, "x", SETTINGS, "abc"), ConflictError);
  }
  await assert.rejects(saveSettings(fakeFetch(500).fetch, REPO, "x", SETTINGS, "abc"),
    (error) => !(error instanceof TokenError) && !(error instanceof ConflictError));
});

test("an unreadable file on GitHub is an error, not empty settings", async () => {
  const { fetch } = fakeFetch(200, { sha: "abc", content: encodeContent("{oops") });
  await assert.rejects(loadSettings(fetch, REPO, "jeton"));
});
