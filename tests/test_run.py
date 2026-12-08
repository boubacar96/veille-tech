import json
from datetime import datetime, timezone
from zoneinfo import ZoneInfo

import pytest

from veille.db import Database
from veille.run import run_pass
from veille.search import matches, normalize, search

PARIS = ZoneInfo("Europe/Paris")
NOW = datetime(2026, 12, 8, 8, 5, tzinfo=timezone.utc)
TS = "Tue, 08 Dec 2026 07:00:00 GMT"


def rss(*titles):
    items = "".join(f"<item><title>{t}</title><link>https://ex.org/{i}-{abs(hash(t))}</link>"
                    f"<pubDate>{TS}</pubDate><description>Texte {t}</description></item>"
                    for i, t in enumerate(titles))
    return f'<?xml version="1.0"?><rss><channel>{items}</channel></rss>'.encode()


@pytest.fixture
def db(tmp_path):
    database = Database(tmp_path / "v.db")
    settings, version = database.get_settings()
    settings["sources"] = [
        {"name": "CERT", "url": "https://cert.example/feed", "category": "securite", "kind": "certfr_alert"},
        {"name": "Blog", "url": "https://blog.example/feed", "category": "dev", "kind": "news"},
    ]
    database.save_settings(settings, version)
    return database


def fetcher(feeds):
    def fetch(url):
        if feeds.get(url) is None:
            raise ConnectionError(url)
        return feeds[url]
    return fetch


def no_ai(prompt):
    raise RuntimeError("pas de clé")


def test_run_pass_writes_digest_archive_and_seen(db):
    feeds = {"https://cert.example/feed": rss("Alerte Exchange"),
             "https://blog.example/feed": rss("Nouveauté Python", "Astuce Git")}
    result = run_pass(db, NOW, fetch=fetcher(feeds), ask=no_ai, tz=PARIS)
    assert result.ok and result.new_items == 3 and result.failed == []
    assert [a["title"] for a in result.alerts] == ["Alerte Exchange"]
    assert result.shown == 2
    digest = db.digest("2026-12-08")
    assert digest["alerts"][0]["severity"] == "Alerte CERT-FR" and digest["tip"]["text"]
    assert len(db.archive_entries()) == 3 and len(db.seen_links()) == 3
    assert db.last_run()["ok"] is True and db.last_run()["new_count"] == 3
    again = run_pass(db, NOW, fetch=fetcher(feeds), ask=no_ai, tz=PARIS)
    assert again.new_items == 0 and again.alerts == []


def test_run_pass_all_sources_down_records_failure(db):
    result = run_pass(db, NOW, fetch=fetcher({}), ask=no_ai, tz=PARIS)
    assert result.ok is False and sorted(result.failed) == ["Blog", "CERT"]
    assert db.last_run()["ok"] is False and db.days() == []


def test_run_pass_nothing_new_no_ai_call(db):
    feeds = {"https://cert.example/feed": rss("A"), "https://blog.example/feed": rss("B")}
    run_pass(db, NOW, fetch=fetcher(feeds), ask=no_ai, tz=PARIS)
    calls = []
    run_pass(db, NOW, fetch=fetcher(feeds), ask=lambda p: calls.append(p) or "{}", tz=PARIS)
    assert calls == []


def test_run_pass_reports_settings_warnings_and_blocked_source(db):
    settings, version = db.get_settings()
    settings["sources"].append({"name": "Interne", "url": "http://10.0.0.2/feed", "category": "dev"})
    db.save_settings(settings, version)

    def fetch(url):
        if "10.0.0.2" in url:
            from veille.netguard import BlockedAddress
            raise BlockedAddress(url)
        return rss("X" + url)

    result = run_pass(db, NOW, fetch=fetch, ask=no_ai, tz=PARIS)
    assert result.ok and "Interne" in result.failed
    assert "Interne" in db.digest("2026-12-08")["failed_sources"]


def test_interrupted_pass_does_not_lose_articles(db, monkeypatch):
    feeds = {"https://cert.example/feed": rss("A"), "https://blog.example/feed": rss("B")}

    def crash(*args, **kwargs):
        raise SystemExit("redéploiement")

    monkeypatch.setattr(db, "merge_digest", crash)
    with pytest.raises(SystemExit):
        run_pass(db, NOW, fetch=fetcher(feeds), ask=no_ai, tz=PARIS)
    monkeypatch.undo()
    again = run_pass(db, NOW, fetch=fetcher(feeds), ask=no_ai, tz=PARIS)
    assert again.new_items == 2


def test_failed_passes_do_not_move_the_window(db):
    from datetime import timedelta
    run_pass(db, NOW - timedelta(days=3), fetch=fetcher({}), ask=no_ai, tz=PARIS)  # nothing yet
    db.record_run(NOW - timedelta(days=3), True, [], [], 0)
    db.record_run(NOW - timedelta(hours=1), False, ["Blog", "CERT"], [], 0)  # long outage
    old = ('<?xml version="1.0"?><rss><channel><item><title>Panne longue</title>'
           '<link>https://ex.org/old</link><pubDate>Mon, 07 Dec 2026 02:00:00 GMT</pubDate>'
           '<description>x</description></item></channel></rss>').encode()
    feeds = {"https://cert.example/feed": old, "https://blog.example/feed": rss("B")}
    result = run_pass(db, NOW, fetch=fetcher(feeds), ask=no_ai, tz=PARIS)
    assert "Panne longue" in [a["title"] for a in result.alerts]


def test_search_accents_and_category(db):
    assert normalize("Mise à JOUR Sécurité") == "mise a jour securite"
    entry = {"title": "Mise à jour Sécurité", "summary": "Correctif Exchange", "source": "CERT-FR", "category": "securite"}
    assert matches(entry, "  EXCHANGE   sécurité ", "") and matches(entry, "cert-fr", "securite")
    assert not matches(entry, "exchange linux", "") and not matches(entry, "", "ia")
    feeds = {"https://cert.example/feed": rss("Faille Sécurité Exchange"), "https://blog.example/feed": rss("Python")}
    run_pass(db, NOW, fetch=fetcher(feeds), ask=no_ai, tz=PARIS)
    found = search(db, "securite", "")
    assert found["total"] == 1 and found["entries"][0]["day"] == "2026-12-08"
    assert search(db, "", "dev")["total"] == 1
    assert json.dumps(search(db, "", "", limit=1))
