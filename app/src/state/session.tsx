import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";

import { Api, login as apiLogin, Offline, SessionExpired } from "../lib/api";
import { normalizeServerUrl } from "../lib/server";
import { copyStore, isWeb, serverStore, tokenStore } from "../storage";
import { queue, queueReady } from "./queue";

export type Status = "loading" | "signedIn" | "signedOut" | "expired";

type Session = {
  status: Status;
  serverUrl: string;
  api: Api | null;
  /** Message for the login screen, e.g. gestures that could not follow to another server. */
  notice: string | null;
  login(url: string, password: string): Promise<void>;
  /** Without force and with unsent gestures, nothing happens and their number is returned. */
  logout(options?: { force?: boolean }): Promise<number>;
  logoutAll(): Promise<void>;
  expire(): Promise<void>;
};

const SessionContext = createContext<Session | null>(null);

const webOrigin = () => (isWeb && typeof window !== "undefined" ? window.location.origin : "");

function plural(n: number, one: string, many: string) {
  return `${n} ${n === 1 ? one : many}`;
}

export function SessionProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<Status>("loading");
  const [serverUrl, setServerUrl] = useState(webOrigin());
  const [token, setToken] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const api = useMemo(() => {
    if (status !== "signedIn") return null;
    if (isWeb) return new Api("", { kind: "cookie" });
    return token ? new Api(serverUrl, { kind: "token", token }) : null;
  }, [status, serverUrl, token]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      await queueReady;
      if (isWeb) {
        // the cookie cannot be read: ask the server whether it still knows us
        try {
          await new Api("", { kind: "cookie" }).state();
          if (!cancelled) setStatus("signedIn");
        } catch (error) {
          if (!cancelled) {
            setStatus("signedOut");
            if (error instanceof Offline) setNotice("Serveur injoignable : réessaie dans un instant.");
          }
        }
        return;
      }
      const [saved, url] = await Promise.all([tokenStore.get(), serverStore.get()]);
      if (cancelled) return;
      if (url) setServerUrl(url);
      if (saved && url) {
        setToken(saved);
        setStatus("signedIn"); // the local copy shows at once; a 401 later sends back to login
      } else {
        setStatus("signedOut");
      }
    })();
    return () => { cancelled = true; };
  }, []);

  const login = useCallback(async (url: string, password: string) => {
    setNotice(null);
    const base = isWeb ? webOrigin() : normalizeServerUrl(url);
    const received = await apiLogin(isWeb ? "" : base, password, isWeb ? "web" : "app");
    const dropped = await queue.adopt(base);
    if (dropped > 0) {
      setNotice(`${plural(dropped, "geste non envoyé a été abandonné", "gestes non envoyés ont été abandonnés")} : ils concernaient un autre serveur.`);
    }
    if (!isWeb) {
      await tokenStore.set(String(received));
      await serverStore.set(base);
      setToken(String(received));
    }
    setServerUrl(base);
    setStatus("signedIn");
  }, []);

  const forget = useCallback(async () => {
    await Promise.all([tokenStore.clear(), copyStore.clear()]);
    setToken(null);
  }, []);

  const logout = useCallback(async ({ force = false }: { force?: boolean } = {}) => {
    if (queue.ops.length > 0 && !force) return queue.ops.length;
    try {
      await api?.logout();
    } catch {
      // offline or already expired: the token is forgotten here anyway
    }
    await queue.clear();
    await forget();
    setStatus("signedOut");
    return 0;
  }, [api, forget]);

  const logoutAll = useCallback(async () => {
    await api?.logoutAll();
    await forget();
    setStatus("signedOut");
  }, [api, forget]);

  const expire = useCallback(async () => {
    await forget(); // the queue stays: it is sent after logging in again to the same server
    setStatus("expired");
  }, [forget]);

  const value = useMemo<Session>(() => ({ status, serverUrl, api, notice, login, logout, logoutAll, expire }),
    [status, serverUrl, api, notice, login, logout, logoutAll, expire]);
  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession(): Session {
  const session = useContext(SessionContext);
  if (!session) throw new Error("useSession hors de SessionProvider");
  return session;
}

export { SessionExpired };
