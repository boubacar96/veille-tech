// One method per server route (veille/server.py). Errors become typed exceptions with French messages.
import type { Op } from "./sync";
import type { Digest, Marks, ProbeResult, SearchResult, ServerState, Settings } from "./types";

export class SessionExpired extends Error {
  constructor() { super("Session expirée : reconnecte-toi."); }
}
export class Stale extends Error {
  constructor() { super("Réglages modifiés ailleurs : ils ont été rechargés, refais tes changements."); }
}
export class Invalid extends Error {
  constructor(public warnings: string[]) { super(warnings[0] ?? "Valeurs refusées par le serveur."); }
}
export class Offline extends Error {
  constructor() { super("Serveur injoignable : vérifie ta connexion."); }
}
export class TooMany extends Error {
  constructor(message = "Trop d'essais : réessaie dans quelques minutes.") { super(message); }
}
export class ServerError extends Error {}

export type Auth = { kind: "cookie" } | { kind: "token"; token: string };
type Fetch = typeof globalThis.fetch;

async function request(fetchImpl: Fetch, url: string, method: string, auth: Auth | null,
  body?: unknown): Promise<Response> {
  const headers: Record<string, string> = { Accept: "application/json" };
  if (method !== "GET") headers["X-Veille"] = "1";
  if (body !== undefined) headers["Content-Type"] = "application/json";
  if (auth?.kind === "token") headers.Authorization = `Bearer ${auth.token}`;
  let response: Response;
  try {
    response = await fetchImpl(url, {
      method, headers, credentials: "same-origin",
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new Offline();
  }
  return response;
}

async function detail(response: Response): Promise<{ detail?: string; warnings?: string[] }> {
  try {
    return await response.json();
  } catch {
    return {};
  }
}

async function check(response: Response): Promise<Response> {
  if (response.ok) return response;
  const body = await detail(response);
  switch (response.status) {
    case 401: throw new SessionExpired();
    case 409: throw new Stale();
    case 422: throw new Invalid(Array.isArray(body.warnings) ? body.warnings : body.detail ? [body.detail] : []);
    case 429: throw new TooMany(body.detail);
    default: throw new ServerError(body.detail ?? `Erreur du serveur (${response.status}).`);
  }
}

/** Returns the session token for the app; the site gets a cookie instead and null here. */
export async function login(base: string, password: string, client: "web" | "app",
  fetchImpl: Fetch = globalThis.fetch): Promise<string | null> {
  const response = await request(fetchImpl, `${base}/api/login`, "POST", null, { password, client });
  if (response.status === 401) throw new ServerError((await detail(response)).detail ?? "Mot de passe incorrect");
  await check(response);
  const body = await response.json();
  return client === "app" ? String(body.token) : null;
}

export class Api {
  constructor(private base: string, private auth: Auth, private fetchImpl: Fetch = globalThis.fetch) {}

  private async call<T>(method: string, path: string, body?: unknown): Promise<T> {
    const response = await check(await request(this.fetchImpl, `${this.base}${path}`, method, this.auth, body));
    return (await response.json()) as T;
  }

  logout() { return this.call<unknown>("POST", "/api/logout"); }
  logoutAll() { return this.call<unknown>("POST", "/api/logout-all"); }
  state() { return this.call<ServerState>("GET", "/api/state"); }

  async digest(day: string): Promise<Digest | null> {
    const response = await request(this.fetchImpl, `${this.base}/api/digest/${encodeURIComponent(day)}`, "GET",
      this.auth);
    if (response.status === 404) return null;
    return (await (await check(response)).json()) as Digest;
  }

  search(q: string, category = "") {
    const query = new URLSearchParams({ q, category }).toString();
    return this.call<SearchResult>("GET", `/api/search?${query}`);
  }

  getSettings() { return this.call<{ settings: Settings; version: number }>("GET", "/api/settings"); }
  putSettings(settings: Settings, version: number) {
    return this.call<{ settings: Settings; version: number }>("PUT", "/api/settings", { settings, version });
  }

  marks() { return this.call<Marks>("GET", "/api/marks"); }
  postMarks(ops: Op[]) { return this.call<Marks>("POST", "/api/marks", { ops }); }

  addDevice(kind: "expo" | "web", token: string) { return this.call<unknown>("POST", "/api/devices", { kind, token }); }
  removeDevice(token: string) { return this.call<unknown>("DELETE", "/api/devices", { token }); }
  async pushKey(): Promise<string> { return (await this.call<{ key: string }>("GET", "/api/push-key")).key; }

  run() { return this.call<unknown>("POST", "/api/run"); }
  async probe(url: string): Promise<ProbeResult> {
    return (await this.call<{ result: ProbeResult }>("POST", "/api/probe", { url })).result;
  }
}
