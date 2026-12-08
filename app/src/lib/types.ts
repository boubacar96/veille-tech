// Shapes the server sends (veille/server.py). Text from feeds and the AI is shown as plain text only.

export type Entry = {
  title?: string;
  link: string;
  summary?: string;
  source?: string;
  category?: string;
  published?: string | null;
  alert?: boolean;
  [key: string]: unknown;
};

export type Digest = {
  date?: string;
  generated_at?: string;
  alerts?: Entry[];
  sections?: Record<string, Entry[] | undefined> | null;
  tip?: { title?: string; text?: string; [key: string]: unknown };
  failed_sources?: string[];
  warnings?: string[];
  ai?: boolean;
};

export type Category = { id: string; name: string; emoji: string; followed: boolean };
export type Source = { name: string; url: string; category: string; kind: string };
export type Notifications = { mode: "alerts" | "all"; start: number; end: number };

export type Settings = {
  version: number;
  categories: Category[];
  sources: Source[];
  notifications: Notifications;
  profile: { first_name: string };
};

export type SavedMark = { link: string; at: string; entry: Entry | null };
export type Marks = { saved: SavedMark[]; read: string[]; treated: string[] };

export type LastRun = { at: string; ok: boolean; failed: string[]; warnings: string[]; new_count: number };

export type ServerState = {
  days: string[];
  last_run: LastRun | null;
  server: { persistent: boolean; version: string };
  profile: { first_name: string };
  counts: { saved: number; treated: number };
};

export type SearchResult = { total: number; entries: Entry[] };
export type ProbeResult = "valid" | "not-a-feed" | "unreachable" | "blocked";
