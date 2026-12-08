"""Everything the server keeps, in one SQLite file on the persistent volume."""
import copy
import hashlib
import json
import secrets
import sqlite3
import threading
from datetime import datetime, timedelta, timezone
from pathlib import Path

from veille.models import Item
from veille.settings import ALERT_KINDS, DEFAULTS

KEEP_DAYS = 7
KEEP_ARCHIVE = 30
KEEP_SEEN = timedelta(days=10)
KEEP_READ = timedelta(days=60)
SESSION_LIFETIME = timedelta(days=90)
MARK_KINDS = ("saved", "read", "treated")

SCHEMA = [
    # version 1
    """
    CREATE TABLE settings (id INTEGER PRIMARY KEY CHECK (id = 1), body TEXT NOT NULL, version INTEGER NOT NULL);
    CREATE TABLE seen (link TEXT PRIMARY KEY, at TEXT NOT NULL);
    CREATE TABLE runs (id INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT NOT NULL, ok INTEGER NOT NULL,
                       failed TEXT NOT NULL, warnings TEXT NOT NULL, new_count INTEGER NOT NULL);
    CREATE TABLE digests (day TEXT PRIMARY KEY, body TEXT NOT NULL);
    CREATE TABLE archive (day TEXT NOT NULL, link TEXT NOT NULL, body TEXT NOT NULL, pos INTEGER NOT NULL,
                          PRIMARY KEY (day, link));
    CREATE TABLE marks (kind TEXT NOT NULL, link TEXT NOT NULL, on_ INTEGER NOT NULL, at TEXT NOT NULL,
                        entry TEXT, PRIMARY KEY (kind, link));
    CREATE TABLE devices (token TEXT PRIMARY KEY, kind TEXT NOT NULL, added TEXT NOT NULL);
    CREATE TABLE receipts (id TEXT PRIMARY KEY, token TEXT NOT NULL);
    CREATE TABLE state (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    CREATE TABLE sessions (hash TEXT PRIMARY KEY, kind TEXT NOT NULL, fingerprint TEXT NOT NULL,
                           expires TEXT NOT NULL);
    """,
]


class StaleSettings(Exception):
    """The settings changed since the version the client edited."""


def _iso(moment: datetime) -> str:
    return moment.astimezone(timezone.utc).isoformat()


def _hash(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def _merge(new: list[dict], old: list[dict]) -> list[dict]:
    merged, seen = [], set()
    for entry in new + old:
        if entry["link"] not in seen:
            seen.add(entry["link"])
            merged.append(entry)
    return merged


class Database:
    def __init__(self, path: Path):
        self.path = Path(path)
        self.path.parent.mkdir(parents=True, exist_ok=True)
        self._lock = threading.RLock()
        self._conn = sqlite3.connect(self.path, check_same_thread=False, isolation_level=None)
        self._conn.row_factory = sqlite3.Row
        self._conn.execute("PRAGMA journal_mode=WAL")
        self._migrate()

    def _migrate(self) -> None:
        with self._lock:
            version = self._conn.execute("PRAGMA user_version").fetchone()[0]
            for number, script in enumerate(SCHEMA[version:], start=version + 1):
                self._conn.executescript(f"BEGIN; {script}; PRAGMA user_version = {number}; COMMIT;")

    def _all(self, sql: str, args=()) -> list[sqlite3.Row]:
        with self._lock:
            return self._conn.execute(sql, args).fetchall()

    def _one(self, sql: str, args=()):
        rows = self._all(sql, args)
        return rows[0] if rows else None

    def _run(self, *statements) -> None:
        """Statements as (sql, args) pairs, in one transaction."""
        with self._lock:
            self._conn.execute("BEGIN IMMEDIATE")
            try:
                for sql, args in statements:
                    self._conn.execute(sql, args)
                self._conn.execute("COMMIT")
            except BaseException:
                self._conn.execute("ROLLBACK")
                raise

    # Settings

    def get_settings(self) -> tuple[dict, int]:
        row = self._one("SELECT body, version FROM settings WHERE id = 1")
        return (json.loads(row["body"]), row["version"]) if row else (copy.deepcopy(DEFAULTS), 0)

    def save_settings(self, settings: dict, expected_version: int) -> int:
        with self._lock:
            current = self.get_settings()[1]
            if current != expected_version:
                raise StaleSettings()
            self._run(("INSERT INTO settings (id, body, version) VALUES (1, ?, ?) "
                       "ON CONFLICT(id) DO UPDATE SET body = excluded.body, version = excluded.version",
                       (json.dumps(settings, ensure_ascii=False), current + 1)))
            return current + 1

    # Passes

    def seen_links(self) -> set[str]:
        return {row["link"] for row in self._all("SELECT link FROM seen")}

    def mark_seen(self, links, at: datetime) -> None:
        self._run(*[("INSERT OR REPLACE INTO seen (link, at) VALUES (?, ?)", (link, _iso(at))) for link in links],
                  ("DELETE FROM seen WHERE at < ?", (_iso(at - KEEP_SEEN),)))

    def record_run(self, at: datetime, ok: bool, failed: list[str], warnings: list[str], new_count: int) -> None:
        self._run(("INSERT INTO runs (at, ok, failed, warnings, new_count) VALUES (?, ?, ?, ?, ?)",
                   (_iso(at), int(ok), json.dumps(failed, ensure_ascii=False),
                    json.dumps(warnings, ensure_ascii=False), new_count)),
                  ("DELETE FROM runs WHERE id NOT IN (SELECT id FROM runs ORDER BY id DESC LIMIT 200)", ()))

    def last_run(self) -> dict | None:
        row = self._one("SELECT * FROM runs ORDER BY id DESC LIMIT 1")
        if not row:
            return None
        return {"at": row["at"], "ok": bool(row["ok"]), "failed": json.loads(row["failed"]),
                "warnings": json.loads(row["warnings"]), "new_count": row["new_count"]}

    def last_success(self) -> datetime | None:
        row = self._one("SELECT at FROM runs WHERE ok = 1 ORDER BY id DESC LIMIT 1")
        return datetime.fromisoformat(row["at"]) if row else None

    # Digests: one per day, later passes add to it

    def merge_digest(self, day: str, digest: dict) -> None:
        with self._lock:
            old = self.digest(day)
            if old:
                old_sections = old.get("sections", {})
                categories = list(digest["sections"]) + [c for c in old_sections if c not in digest["sections"]]
                digest = {**digest,
                          "alerts": _merge(digest["alerts"], old.get("alerts", [])),
                          "sections": {c: _merge(digest["sections"].get(c, []), old_sections.get(c, []))
                                       for c in categories},
                          "ai": bool(digest["ai"] and old.get("ai"))}
            keep = [d for d in sorted({day, *self._digest_days()}, reverse=True)][:KEEP_DAYS]
            self._run(("INSERT OR REPLACE INTO digests (day, body) VALUES (?, ?)",
                       (day, json.dumps(digest, ensure_ascii=False))),
                      (f"DELETE FROM digests WHERE day NOT IN ({','.join('?' * len(keep))})", keep))

    def _digest_days(self) -> list[str]:
        return [row["day"] for row in self._all("SELECT day FROM digests")]

    def digest(self, day: str) -> dict | None:
        row = self._one("SELECT body FROM digests WHERE day = ?", (day,))
        return json.loads(row["body"]) if row else None

    def days(self) -> list[str]:
        return [row["day"] for row in self._all("SELECT day FROM digests ORDER BY day DESC LIMIT ?", (KEEP_DAYS,))]

    # Archive: every article kept, for search

    def add_archive(self, day: str, items: list[Item]) -> None:
        with self._lock:
            row = self._one("SELECT MAX(pos) AS top FROM archive WHERE day = ?", (day,))
            top = (row["top"] or 0) if row else 0
            statements = []
            for offset, it in enumerate(reversed(items), start=1):  # newest first when read by pos DESC
                body = {"title": it.title, "link": it.link, "source": it.source, "category": it.category,
                        "summary": it.summary[:300],
                        "published": it.published.isoformat() if it.published else None,
                        "alert": it.kind in ALERT_KINDS}
                statements.append(("INSERT OR REPLACE INTO archive (day, link, body, pos) VALUES (?, ?, ?, ?)",
                                   (day, it.link, json.dumps(body, ensure_ascii=False), top + offset)))
            # Mark the day as present even when nothing new was found.
            statements.append(("INSERT OR IGNORE INTO state (key, value) VALUES (?, 'true')", (f"archive:{day}",)))
            self._run(*statements)
            days = sorted({k["key"][8:] for k in self._all("SELECT key FROM state WHERE key LIKE 'archive:%'")},
                          reverse=True)
            for old_day in days[KEEP_ARCHIVE:]:
                self._run(("DELETE FROM archive WHERE day = ?", (old_day,)),
                          ("DELETE FROM state WHERE key = ?", (f"archive:{old_day}",)))

    def archive_entries(self) -> list[dict]:
        rows = self._all("SELECT day, body FROM archive ORDER BY day DESC, pos DESC")
        return [{**json.loads(row["body"]), "day": row["day"]} for row in rows]

    # Gestures from the phone or the website: the most recent one wins

    def set_mark(self, kind: str, link: str, on: bool, at: datetime, entry: dict | None = None) -> bool:
        if kind not in MARK_KINDS:
            raise ValueError(kind)
        with self._lock:
            row = self._one("SELECT at FROM marks WHERE kind = ? AND link = ?", (kind, link))
            if row and datetime.fromisoformat(row["at"]) > at:
                return False
            body = json.dumps(entry, ensure_ascii=False) if (on and kind == "saved" and entry) else None
            statements = [("INSERT OR REPLACE INTO marks (kind, link, on_, at, entry) VALUES (?, ?, ?, ?, ?)",
                           (kind, link, int(on), _iso(at), body))]
            if kind == "read":
                statements.append(("DELETE FROM marks WHERE kind = 'read' AND at < ?",
                                   (_iso(at - KEEP_READ),)))
            self._run(*statements)
            return True

    def marks(self, kind: str) -> list[dict]:
        rows = self._all("SELECT link, at, entry FROM marks WHERE kind = ? AND on_ = 1 ORDER BY at DESC", (kind,))
        return [{"link": r["link"], "at": r["at"], "entry": json.loads(r["entry"]) if r["entry"] else None}
                for r in rows]

    # Devices that receive notifications

    def add_device(self, kind: str, token: str) -> None:
        self._run(("INSERT OR IGNORE INTO devices (token, kind, added) VALUES (?, ?, ?)",
                   (token, kind, _iso(datetime.now(timezone.utc)))))

    def remove_device(self, token: str) -> None:
        self._run(("DELETE FROM devices WHERE token = ?", (token,)),
                  ("DELETE FROM receipts WHERE token = ?", (token,)))

    def devices(self) -> list[dict]:
        return [{"kind": r["kind"], "token": r["token"]}
                for r in self._all("SELECT kind, token FROM devices ORDER BY added, rowid")]

    def add_receipts(self, ids: list[str], token_by_id: dict) -> None:
        self._run(*[("INSERT OR REPLACE INTO receipts (id, token) VALUES (?, ?)", (i, token_by_id[i])) for i in ids])

    def pending_receipts(self) -> dict[str, str]:
        return {r["id"]: r["token"] for r in self._all("SELECT id, token FROM receipts")}

    def clear_receipts(self, ids) -> None:
        self._run(*[("DELETE FROM receipts WHERE id = ?", (i,)) for i in ids])

    # Key/value state

    def get_state(self, key: str, default=None):
        row = self._one("SELECT value FROM state WHERE key = ?", (key,))
        return json.loads(row["value"]) if row else default

    def set_state(self, key: str, value) -> None:
        self._run(("INSERT OR REPLACE INTO state (key, value) VALUES (?, ?)",
                   (key, json.dumps(value, ensure_ascii=False))))

    # Sessions: only a hash of the token is stored

    def create_session(self, kind: str, fingerprint: str, now: datetime | None = None) -> str:
        token = secrets.token_urlsafe(32)
        expires = (now or datetime.now(timezone.utc)) + SESSION_LIFETIME
        self._run(("INSERT INTO sessions (hash, kind, fingerprint, expires) VALUES (?, ?, ?, ?)",
                   (_hash(token), kind, fingerprint, _iso(expires))))
        return token

    def session(self, token: str, now: datetime | None = None) -> dict | None:
        row = self._one("SELECT * FROM sessions WHERE hash = ?", (_hash(token),))
        if not row:
            return None
        expires = datetime.fromisoformat(row["expires"])
        if expires <= (now or datetime.now(timezone.utc)):
            self.delete_session(token)
            return None
        return {"id": row["hash"][:12], "kind": row["kind"], "fingerprint": row["fingerprint"], "expires": expires}

    def touch_session(self, token: str, until: datetime) -> None:
        self._run(("UPDATE sessions SET expires = ? WHERE hash = ?", (_iso(until), _hash(token))))

    def delete_session(self, token: str) -> None:
        self._run(("DELETE FROM sessions WHERE hash = ?", (_hash(token),)))

    def delete_all_sessions(self) -> None:
        self._run(("DELETE FROM sessions", ()))
