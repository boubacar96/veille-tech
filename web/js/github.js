// Shared settings live in config/settings.json of the repository. The app
// writes them through the GitHub API with a fine-grained token kept on the phone.
// The token is sent to api.github.com and nowhere else.

const API = "https://api.github.com";
const FILE = "config/settings.json";

/** The token is missing rights, expired, or the repository is wrong. */
export class TokenError extends Error {}
/** The file changed on GitHub since it was read. */
export class ConflictError extends Error {}

/** `<owner>.github.io/<repo>/` → { owner, repo } ; anything else → null. */
export function repoFromLocation(loc) {
  const host = /^([a-z0-9-]+)\.github\.io$/i.exec(loc.hostname);
  if (!host) return null;
  const first = loc.pathname.split("/").filter(Boolean)[0];
  const repo = first && !first.includes(".") ? first : `${host[1]}.github.io`;
  return { owner: host[1], repo };
}

export function encodeContent(text) {
  let binary = "";
  for (const byte of new TextEncoder().encode(text)) binary += String.fromCharCode(byte);
  return btoa(binary);
}

export function decodeContent(base64) {
  const binary = atob(base64.replace(/\s/g, ""));
  return new TextDecoder().decode(Uint8Array.from(binary, (char) => char.charCodeAt(0)));
}

function request(fetch, repo, token, options = {}) {
  const url = `${API}/repos/${encodeURIComponent(repo.owner)}/${encodeURIComponent(repo.repo)}/contents/${FILE}`;
  return fetch(url, {
    cache: "no-store",
    ...options,
    headers: {
      Accept: "application/vnd.github+json",
      Authorization: `Bearer ${token}`,
      "X-GitHub-Api-Version": "2022-11-28",
    },
  });
}

function check(response) {
  if ([401, 403, 404].includes(response.status)) throw new TokenError(`GitHub : ${response.status}`);
  if ([409, 422].includes(response.status)) throw new ConflictError(`GitHub : ${response.status}`);
  if (!response.ok) throw new Error(`GitHub : ${response.status}`);
}

export async function loadSettings(fetch, repo, token) {
  const response = await request(fetch, repo, token);
  check(response);
  const file = await response.json();
  return { settings: JSON.parse(decodeContent(file.content)), sha: file.sha };
}

export async function saveSettings(fetch, repo, token, settings, sha) {
  const response = await request(fetch, repo, token, {
    method: "PUT",
    body: JSON.stringify({
      message: "config: réglages depuis l'application",
      content: encodeContent(`${JSON.stringify(settings, null, 2)}\n`),
      sha,
    }),
  });
  check(response);
  return { sha: (await response.json()).content.sha };
}
