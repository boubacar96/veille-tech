import { Api, Invalid, login, Offline, SessionExpired, Stale, TooMany } from "../api";

type Call = { url: string; init: RequestInit };

function fake(status: number, body: unknown = {}) {
  const calls: Call[] = [];
  const fetch = async (url: string, init: RequestInit = {}) => {
    calls.push({ url, init });
    return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
  };
  return { calls, fetch: fetch as unknown as typeof globalThis.fetch };
}

const headers = (call: Call) => new Headers(call.init.headers);

test("api adds header and maps errors", async () => {
  const ok = fake(200, { saved: [], read: [], treated: [] });
  const api = new Api("https://veille.example.org", { kind: "token", token: "jeton" }, ok.fetch);
  await api.marks();
  await api.postMarks([]);
  expect(ok.calls[0].url).toBe("https://veille.example.org/api/marks");
  expect(headers(ok.calls[0]).get("Authorization")).toBe("Bearer jeton");
  expect(headers(ok.calls[0]).get("X-Veille")).toBeNull();
  expect(ok.calls[1].init.method).toBe("POST");
  expect(headers(ok.calls[1]).get("X-Veille")).toBe("1");
  expect(JSON.parse(String(ok.calls[1].init.body))).toEqual({ ops: [] });

  const web = fake(200, {});
  await new Api("", { kind: "cookie" }, web.fetch).run();
  expect(web.calls[0].url).toBe("/api/run");
  expect(headers(web.calls[0]).get("Authorization")).toBeNull();
  expect(web.calls[0].init.credentials).toBe("same-origin");

  const errors: [number, unknown, unknown][] = [
    [401, {}, SessionExpired], [409, {}, Stale], [429, {}, TooMany],
  ];
  for (const [status, body, kind] of errors) {
    const api2 = new Api("https://s", { kind: "token", token: "t" }, fake(status, body).fetch);
    await expect(api2.state()).rejects.toBeInstanceOf(kind as never);
  }
  const invalid = new Api("https://s", { kind: "token", token: "t" },
    fake(422, { warnings: ["Prénom invalide : il a été retiré."] }).fetch);
  const error = await invalid.putSettings({} as never, 1).catch((e) => e);
  expect(error).toBeInstanceOf(Invalid);
  expect(error.warnings).toEqual(["Prénom invalide : il a été retiré."]);

  const offline = new Api("https://s", { kind: "token", token: "t" },
    (async () => { throw new TypeError("Network request failed"); }) as never);
  await expect(offline.state()).rejects.toBeInstanceOf(Offline);
  expect(await new Api("https://s", { kind: "cookie" }, fake(404).fetch).digest("2026-12-07")).toBeNull();
  expect(await new Api("https://s", { kind: "cookie" }, fake(200, { result: "valid" }).fetch).probe("https://x"))
    .toBe("valid");
});

test("login returns the token for the app and nothing for the site", async () => {
  const app = fake(200, { token: "jeton" });
  expect(await login("https://s", "mdp", "app", app.fetch)).toBe("jeton");
  expect(headers(app.calls[0]).get("X-Veille")).toBe("1");
  expect(JSON.parse(String(app.calls[0].init.body))).toEqual({ password: "mdp", client: "app" });
  expect(await login("", "mdp", "web", fake(200, { ok: true }).fetch)).toBeNull();
  const wrong = await login("https://s", "non", "app", fake(401, { detail: "Mot de passe incorrect" }).fetch)
    .catch((e) => e);
  expect(wrong.message).toBe("Mot de passe incorrect");
  await expect(login("https://s", "x", "app", fake(429, {}).fetch)).rejects.toBeInstanceOf(TooMany);
});
