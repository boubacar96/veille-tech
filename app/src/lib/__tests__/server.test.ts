import { normalizeServerUrl } from "../server";

test("normalizeServerUrl accepts what people actually type", () => {
  expect(normalizeServerUrl("veille.example.org")).toBe("https://veille.example.org");
  expect(normalizeServerUrl("  HTTPS://Veille.Example.org/  ")).toBe("https://veille.example.org");
  expect(normalizeServerUrl("https://veille.example.org/connexion?x=1#y")).toBe("https://veille.example.org");
  expect(normalizeServerUrl("veille.example.org:8443")).toBe("https://veille.example.org:8443");
  expect(normalizeServerUrl("http://localhost:8000")).toBe("http://localhost:8000");
  expect(normalizeServerUrl("http://127.0.0.1:8000/")).toBe("http://127.0.0.1:8000");
});

test("normalizeServerUrl refuses what cannot be a server", () => {
  expect(() => normalizeServerUrl("")).toThrow(/adresse/i);
  expect(() => normalizeServerUrl("   ")).toThrow(/adresse/i);
  expect(() => normalizeServerUrl("http://veille.example.org")).toThrow(/https/);
  expect(() => normalizeServerUrl("ftp://veille.example.org")).toThrow(/https/);
  expect(() => normalizeServerUrl("pas une adresse")).toThrow(/adresse/i);
  expect(() => normalizeServerUrl("https://")).toThrow(/adresse/i);
  expect(() => normalizeServerUrl("javascript:alert(1)")).toThrow();
  expect(() => normalizeServerUrl("https://user:pass@veille.example.org")).toThrow(/adresse/i);
});
