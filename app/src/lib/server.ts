const LOCAL = new Set(["localhost", "127.0.0.1"]);
const BAD = "Adresse du serveur invalide : écris par exemple veille.mondomaine.fr";

/** The server address typed at the first login, reduced to https://host[:port]. */
export function normalizeServerUrl(input: string): string {
  let text = String(input ?? "").trim();
  if (!text) throw new Error("Écris l'adresse de ton serveur.");
  const scheme = /^([a-z][a-z0-9+.-]*):/i.exec(text);
  if (scheme && !/^[a-z0-9.-]+:\d+/i.test(text)) {
    const name = scheme[1].toLowerCase();
    if (name !== "http" && name !== "https") throw new Error("L'adresse doit commencer par https://.");
  } else {
    text = `https://${text}`;
  }
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    throw new Error(BAD);
  }
  const host = url.hostname.toLowerCase();
  if (!host || url.username || url.password || !/^[a-z0-9.-]+$|^\[[0-9a-f:]+\]$/i.test(host)) throw new Error(BAD);
  if (!LOCAL.has(host) && !host.includes(".")) throw new Error(BAD);
  if (url.protocol === "http:" && !LOCAL.has(host)) {
    throw new Error("L'adresse doit commencer par https:// : le mot de passe ne doit pas circuler en clair.");
  }
  return `${url.protocol}//${host}${url.port ? `:${url.port}` : ""}`;
}
