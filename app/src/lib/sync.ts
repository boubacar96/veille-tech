// Gestures (keep, read, treated) work offline: they wait in a queue and the most recent one wins.
import type { Entry, Marks } from "./types";

export type Op = { kind: "saved" | "read" | "treated"; link: string; on: boolean; at: string; entry?: Entry };

export interface Storage {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  removeItem(key: string): Promise<void>;
}

export function emptyMarks(): Marks {
  return { saved: [], read: [], treated: [] };
}

const time = (at: string) => Date.parse(at) || 0;

/** Apply gestures in time order; for each (kind, link) the most recent gesture decides. */
export function applyOps(marks: Marks, ops: Op[]): Marks {
  const saved = new Map(marks.saved.map((s) => [s.link, s]));
  const read = new Set(marks.read);
  const treated = new Set(marks.treated);
  const last = new Map<string, number>();
  for (const s of marks.saved) last.set(`saved ${s.link}`, time(s.at));
  for (const op of [...ops].sort((a, b) => time(a.at) - time(b.at))) {
    const key = `${op.kind} ${op.link}`;
    if ((last.get(key) ?? -Infinity) > time(op.at)) continue;
    last.set(key, time(op.at));
    if (op.kind === "saved") {
      if (op.on) saved.set(op.link, { link: op.link, at: op.at, entry: op.entry ?? saved.get(op.link)?.entry ?? null });
      else saved.delete(op.link);
    } else {
      const set = op.kind === "read" ? read : treated;
      if (op.on) set.add(op.link);
      else set.delete(op.link);
    }
  }
  return {
    saved: [...saved.values()].sort((a, b) => time(b.at) - time(a.at)),
    read: [...read],
    treated: [...treated],
  };
}

/** What the screen shows: the server's state with the gestures not yet sent on top. */
export function mergeServer(server: Marks, pending: Op[]): Marks {
  return applyOps(server, pending);
}

const KEY = "veille.queue";

/** Gestures not yet sent, kept on the device with the server they belong to. */
export class Queue {
  ops: Op[] = [];
  owner: string | null = null;

  constructor(private storage: Storage) {}

  async load(): Promise<void> {
    try {
      const raw = JSON.parse((await this.storage.getItem(KEY)) ?? "null");
      if (raw && Array.isArray(raw.ops)) {
        this.ops = raw.ops.filter((op: Op) => op && typeof op.link === "string" && typeof op.at === "string");
        this.owner = typeof raw.owner === "string" ? raw.owner : null;
      }
    } catch {
      // unreadable copy: start empty rather than crash
    }
  }

  private async save(): Promise<void> {
    await this.storage.setItem(KEY, JSON.stringify({ owner: this.owner, ops: this.ops }));
  }

  async push(op: Op): Promise<void> {
    this.ops = [...this.ops, op];
    await this.save();
  }

  /** Send everything waiting. On failure the queue is kept and the error rethrown; null when empty. */
  async flush(send: (ops: Op[]) => Promise<Marks>): Promise<Marks | null> {
    if (this.ops.length === 0) return null;
    const batch = this.ops;
    const result = await send(batch);
    this.ops = this.ops.filter((op) => !batch.includes(op)); // gestures made while sending stay
    await this.save();
    return result;
  }

  /** Forget every waiting gesture: a voluntary logout the user confirmed. */
  async clear(): Promise<void> {
    this.ops = [];
    await this.save();
  }

  /** Same server: keep the gestures. Another one: they cannot go there, drop them and say how many. */
  /** How many gestures adopt(server) would drop: asked before logging in to another server. */
  wouldDrop(server: string): number {
    return this.owner === null || this.owner === server ? 0 : this.ops.length;
  }

  async adopt(server: string): Promise<number> {
    if (this.owner === server) return 0;
    const dropped = this.owner === null ? 0 : this.ops.length;
    if (this.owner !== null) this.ops = [];
    this.owner = server;
    await this.save();
    return dropped;
  }
}
