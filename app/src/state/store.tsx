import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { AppState } from "react-native";

import { Offline, SessionExpired } from "../lib/api";
import { readAgainOnReturn } from "../lib/logic";
import { emptyMarks, mergeServer, type Op } from "../lib/sync";
import type { Digest, Marks, ServerState, Settings } from "../lib/types";
import { copyStore, isWeb } from "../storage";
import { queue, queueReady } from "./queue";
import { useSession } from "./session";

type SettingsBox = { settings: Settings; version: number };

type Store = {
  days: string[];
  digests: Record<string, Digest>;
  marks: Marks;
  settings: SettingsBox | null;
  state: ServerState | null;
  offline: boolean;
  lastSync: Date | null;
  loading: boolean;
  refresh(): Promise<void>;
  mark(op: Omit<Op, "at">): Promise<void>;
  setSettings(box: SettingsBox): void;
  /** Turns a SessionExpired into the login screen; returns true when the error was handled that way. */
  handle(error: unknown): boolean;
};

const StoreContext = createContext<Store | null>(null);
const KEEP_DAYS = 7;

export function StoreProvider({ children }: { children: ReactNode }) {
  const { api, status, expire } = useSession();
  const [serverMarks, setServerMarks] = useState<Marks>(emptyMarks());
  const [pending, setPending] = useState<Op[]>(queue.ops);
  const [digests, setDigests] = useState<Record<string, Digest>>({});
  const [state, setState] = useState<ServerState | null>(null);
  const [settings, setSettings] = useState<SettingsBox | null>(null);
  const [offline, setOffline] = useState(false);
  const [lastSync, setLastSync] = useState<Date | null>(null);
  const [loading, setLoading] = useState(true);
  const loadedAt = useRef(0);
  const running = useRef<Promise<void> | null>(null);

  const handle = useCallback((error: unknown) => {
    if (error instanceof SessionExpired) {
      void expire();
      return true;
    }
    if (error instanceof Offline) setOffline(true);
    return false;
  }, [expire]);

  useEffect(() => {
    void queueReady.then(() => setPending([...queue.ops]));
  }, [status]);

  // signed out or expired: nothing of the previous session stays on screen
  useEffect(() => {
    if (status === "signedIn") return;
    setServerMarks(emptyMarks());
    setDigests({});
    setState(null);
    setSettings(null);
    setLastSync(null);
    loadedAt.current = 0;
  }, [status]);

  // the phone shows its last copy at once, before the network answers
  useEffect(() => {
    if (status !== "signedIn" || isWeb) return;
    copyStore.get().then((copy) => {
      if (!copy) return;
      setState((now) => now ?? copy.state);
      setDigests((now) => (Object.keys(now).length ? now : copy.digests));
      setServerMarks((now) => (now.saved.length || now.read.length || now.treated.length ? now : copy.marks));
      setSettings((now) => now ?? copy.settings);
      setLastSync((now) => now ?? new Date(copy.savedAt));
    });
  }, [status]);

  const flush = useCallback(async () => {
    if (!api) return;
    const result = await queue.flush((ops) => api.postMarks(ops));
    setPending([...queue.ops]);
    if (result) setServerMarks(result);
  }, [api]);

  const refresh = useCallback(async () => {
    if (!api) return;
    if (running.current) return running.current;
    const work = (async () => {
      setLoading(true);
      try {
        await flush(); // gestures first, so the state read back already contains them
        const [nextState, nextMarks, nextSettings] = await Promise.all([api.state(), api.marks(), api.getSettings()]);
        const days = nextState.days.slice(0, KEEP_DAYS);
        const fetched = await Promise.all(days.map((day, index) =>
          index === 0 || !digests[day] ? api.digest(day) : Promise.resolve(digests[day])));
        const nextDigests: Record<string, Digest> = {};
        days.forEach((day, index) => { const d = fetched[index]; if (d) nextDigests[day] = d; });
        const now = new Date();
        setState(nextState);
        setServerMarks(nextMarks);
        setSettings(nextSettings);
        setDigests(nextDigests);
        setOffline(false);
        setLastSync(now);
        loadedAt.current = now.getTime();
        await copyStore.set({ state: nextState, digests: nextDigests, marks: nextMarks, settings: nextSettings,
          savedAt: now.toISOString() });
      } catch (error) {
        handle(error);
      } finally {
        setLoading(false);
        running.current = null;
      }
    })();
    running.current = work;
    return work;
  }, [api, digests, flush, handle]);

  useEffect(() => {
    if (status === "signedIn" && api) void refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status, api]);

  // back to the front: read again if the copy is old, gestures wait, or the server was out of reach
  const offlineNow = useRef(offline);
  useEffect(() => { offlineNow.current = offline; }, [offline]);
  useEffect(() => {
    const sub = AppState.addEventListener("change", (next) => {
      if (next === "active" && readAgainOnReturn({ loadedAt: loadedAt.current, now: Date.now(),
        waiting: queue.ops.length, offline: offlineNow.current })) void refresh();
    });
    const online = () => void refresh();
    if (isWeb && typeof window !== "undefined") window.addEventListener("online", online);
    return () => {
      sub.remove();
      if (isWeb && typeof window !== "undefined") window.removeEventListener("online", online);
    };
  }, [refresh]);

  // out of reach: try again every minute, so gestures made offline reach the server when the network is back
  useEffect(() => {
    if (!offline || status !== "signedIn") return;
    const timer = setInterval(() => void refresh(), 60 * 1000);
    return () => clearInterval(timer);
  }, [offline, status, refresh]);

  const mark = useCallback(async (op: Omit<Op, "at">) => {
    await queue.push({ ...op, at: new Date().toISOString() });
    setPending([...queue.ops]);
    try {
      await flush();
      setOffline(false);
    } catch (error) {
      handle(error); // offline: the gesture waits in the queue and shows already
    }
  }, [flush, handle]);

  const value = useMemo<Store>(() => ({
    days: state?.days ?? Object.keys(digests).sort().reverse(),
    digests,
    marks: mergeServer(serverMarks, pending),
    settings,
    state,
    offline,
    lastSync,
    loading,
    refresh,
    mark,
    setSettings,
    handle,
  }), [state, digests, serverMarks, pending, settings, offline, lastSync, loading, refresh, mark, handle]);
  return <StoreContext.Provider value={value}>{children}</StoreContext.Provider>;
}

export function useStore(): Store {
  const store = useContext(StoreContext);
  if (!store) throw new Error("useStore hors de StoreProvider");
  return store;
}
