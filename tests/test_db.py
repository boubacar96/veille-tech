import copy
import sqlite3
from datetime import datetime, timedelta, timezone

import pytest

from veille.db import Database, StaleSettings
from veille.models import Item
from veille.settings import DEFAULTS

T0 = datetime(2026, 12, 8, 7, 5, tzinfo=timezone.utc)


@pytest.fixture
def db(tmp_path):
    return Database(tmp_path / "veille.db")


def entry(link):
    return {"title": link, "summary": "", "action": "", "link": link, "source": "S"}


def digest(day, links=("https://a",), ai=True, section="securite"):
    return {"date": day, "generated_at": f"{day}T06:00:00+00:00", "alerts": [],
            "sections": {section: [entry(l) for l in links]}, "ai": ai,
            "tip": {"text": "t"}, "failed_sources": [], "warnings": []}


def test_empty_db_gives_defaults(db):
    settings, version = db.get_settings()
    assert settings == DEFAULTS and version == 0
    assert db.days() == [] and db.last_run() is None and db.devices() == []


def test_settings_version_conflict(db):
    changed = copy.deepcopy(DEFAULTS)
    changed["profile"]["first_name"] = "Awa"
    assert db.save_settings(changed, 0) == 1
    assert db.get_settings() == (changed, 1)
    with pytest.raises(StaleSettings):
        db.save_settings(DEFAULTS, 0)
    assert db.save_settings(DEFAULTS, 1) == 2


def test_digest_merge_same_rules_as_v2(db):
    db.merge_digest("2026-12-08", digest("2026-12-08", ("https://a", "https://b")))
    db.merge_digest("2026-12-08", digest("2026-12-08", ("https://c", "https://a")))
    assert [e["link"] for e in db.digest("2026-12-08")["sections"]["securite"]] == \
        ["https://c", "https://a", "https://b"]
    for n in range(4):
        db.merge_digest("2026-12-09", digest("2026-12-09", [f"https://{n}/{i}" for i in range(3)]))
    assert len(db.digest("2026-12-09")["sections"]["securite"]) == 12
    db.merge_digest("2026-12-08", digest("2026-12-08", ("https://d",), ai=False))
    db.merge_digest("2026-12-08", digest("2026-12-08", ("https://e",)))
    assert db.digest("2026-12-08")["ai"] is False
    db.merge_digest("2026-12-08", digest("2026-12-08", ("https://j",), section="jeux"))
    sections = db.digest("2026-12-08")["sections"]
    assert list(sections)[0] == "jeux" and sections["securite"][0]["link"] == "https://e"
    for d in range(1, 10):
        db.merge_digest(f"2026-11-0{d}", digest(f"2026-11-0{d}"))
    assert db.days() == ["2026-12-09", "2026-12-08", "2026-11-09", "2026-11-08",
                         "2026-11-07", "2026-11-06", "2026-11-05"]
    assert db.digest("2026-11-04") is None


def article(n, kind="news", text="Texte"):
    return Item(f"Titre {n}", f"https://ex.org/{n}", text, T0, "Src", "dev", kind)


def test_archive_thirty_days_and_merge(db):
    db.add_archive("2026-12-08", [article(1), article(2, "kev", "x" * 400)])
    db.add_archive("2026-12-08", [article(2, "kev"), article(3)])
    rows = [e for e in db.archive_entries() if e["day"] == "2026-12-08"]
    assert [e["link"] for e in rows] == ["https://ex.org/2", "https://ex.org/3", "https://ex.org/1"]
    assert rows[0]["alert"] is True and rows[2]["summary"] == "Texte"
    assert rows[2]["published"] == T0.isoformat()
    for d in range(1, 32):
        db.add_archive(f"2026-10-{d:02d}", [article(100 + d)])
    days = sorted({e["day"] for e in db.archive_entries()}, reverse=True)
    assert len(days) == 30 and days[0] == "2026-12-08" and "2026-10-02" not in days


def test_mark_last_writer_wins(db):
    t1, t2, t3 = T0, T0 + timedelta(minutes=1), T0 + timedelta(minutes=2)
    assert db.set_mark("saved", "https://a", True, t2, entry("https://a")) is True
    assert db.set_mark("saved", "https://a", False, t1) is False
    assert [m["link"] for m in db.marks("saved")] == ["https://a"]
    assert db.marks("saved")[0]["entry"]["title"] == "https://a"
    assert db.set_mark("saved", "https://a", False, t3) is True
    assert db.marks("saved") == []
    db.set_mark("treated", "https://x", True, t1)
    db.set_mark("read", "https://x", True, t1)
    assert [m["link"] for m in db.marks("treated")] == ["https://x"]
    with pytest.raises(ValueError):
        db.set_mark("autre", "https://x", True, t1)


def test_saved_entry_survives_archive_purge(db):
    db.set_mark("saved", "https://ex.org/1", True, T0, {"link": "https://ex.org/1", "title": "Gardé"})
    db.add_archive("2026-10-01", [article(1)])
    for d in range(2, 32):
        db.add_archive(f"2026-10-{d:02d}", [])
    assert "2026-10-01" not in {e["day"] for e in db.archive_entries()}
    assert db.marks("saved")[0]["entry"]["title"] == "Gardé"


def test_seen_purged_after_ten_days(db):
    db.mark_seen(["https://old"], T0 - timedelta(days=11))
    db.mark_seen(["https://new"], T0)
    assert db.seen_links() == {"https://new"}


def test_runs_recorded(db):
    db.record_run(T0, False, ["A"], ["w"], 0)
    assert db.last_run() == {"at": T0.isoformat(), "ok": False, "failed": ["A"], "warnings": ["w"], "new_count": 0}
    assert db.last_success() is None
    db.record_run(T0 + timedelta(hours=2), True, [], [], 5)
    assert db.last_success() == T0 + timedelta(hours=2)


def test_devices_receipts_and_state(db):
    db.add_device("expo", "ExponentPushToken[a]")
    db.add_device("expo", "ExponentPushToken[a]")
    db.add_device("web", '{"endpoint":"https://push"}')
    assert [d["kind"] for d in db.devices()] == ["expo", "web"]
    db.add_receipts(["r1"], {"r1": "ExponentPushToken[a]"})
    assert db.pending_receipts() == {"r1": "ExponentPushToken[a]"}
    db.clear_receipts(["r1"])
    db.remove_device("ExponentPushToken[a]")
    assert len(db.devices()) == 1 and db.pending_receipts() == {}
    assert db.get_state("notify", {}) == {}
    db.set_state("notify", {"summary_date": "2026-12-08"})
    assert db.get_state("notify") == {"summary_date": "2026-12-08"}


def test_session_token_stored_hashed(db, tmp_path):
    token = db.create_session("app", "fp", now=T0)
    raw = (tmp_path / "veille.db").read_bytes() + b"".join(
        p.read_bytes() for p in tmp_path.glob("veille.db-*"))
    assert token.encode() not in raw
    session = db.session(token, now=T0)
    assert session["kind"] == "app" and session["fingerprint"] == "fp"


def test_session_expiry_touch_and_delete(db):
    token = db.create_session("web", "fp", now=T0)
    assert db.session(token, now=T0 + timedelta(days=89)) is not None
    assert db.session(token, now=T0 + timedelta(days=91)) is None
    other = db.create_session("web", "fp", now=T0)
    db.touch_session(other, T0 + timedelta(days=200))
    assert db.session(other, now=T0 + timedelta(days=150)) is not None
    db.delete_session(other)
    assert db.session(other, now=T0) is None
    a, b = db.create_session("web", "fp", now=T0), db.create_session("app", "fp", now=T0)
    db.delete_all_sessions()
    assert db.session(a, now=T0) is None and db.session(b, now=T0) is None


def test_migrations_idempotent(tmp_path):
    Database(tmp_path / "v.db").set_state("k", 1)
    again = Database(tmp_path / "v.db")
    assert again.get_state("k") == 1
    assert sqlite3.connect(tmp_path / "v.db").execute("PRAGMA user_version").fetchone()[0] >= 1
