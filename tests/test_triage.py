from datetime import datetime, timedelta, timezone

from veille.models import Item
from veille.triage import fresh, split_alerts

NOW = datetime(2026, 12, 8, 6, 0, tzinfo=timezone.utc)


def item(title="T", link="https://ex.org/a", hours=1, kind="news", published=...):
    when = NOW - timedelta(hours=hours) if published is ... else published
    return Item(title, link, "", when, "S", "securite", kind)


def test_first_run_uses_36h():
    kept = fresh([item("a", "https://a", 35), item("b", "https://b", 37)], None, NOW)
    assert [i.title for i in kept] == ["a"]


def test_undated_feed_still_shows_its_new_articles():
    undated = [item(f"Sans date {n}", f"https://u/{n}", published=None) for n in range(15)]
    kept = fresh(undated + [item("Daté", "https://d")], None, NOW)
    assert [i.title for i in kept][:2] == ["Daté", "Sans date 0"]
    assert len(kept) == 1 + 10  # an undated feed cannot flood a pass
    again = fresh(undated, NOW, NOW, seen={i.link for i in kept})
    assert [i.link for i in again] == [f"https://u/{n}" for n in range(10, 15)]
    assert fresh(undated, NOW, NOW, seen={i.link for i in undated}) == []


def test_duplicates_removed():
    items = [item("Titre", "https://a"), item("titre", "https://b"), item("Autre", "https://a")]
    assert len(fresh(items, None, NOW)) == 1


def test_newest_first_and_since():
    since = NOW - timedelta(hours=10)
    kept = fresh([item("old", "https://o", 40), item("x", "https://x", 5), item("y", "https://y", 1)], since, NOW)
    assert [i.title for i in kept] == ["y", "x"]


def test_kev_same_day_kept():
    since = datetime(2026, 12, 8, 5, 0, tzinfo=timezone.utc)
    kev = item("CVE — Microsoft Windows", kind="kev", published=datetime(2026, 12, 8, tzinfo=timezone.utc))
    assert fresh([kev], since, NOW) == [kev]


def test_alert_rules():
    a = item("Produit inconnu", "https://1", kind="certfr_alert")
    b = item("CVE-1 — Microsoft Windows", "https://2", kind="kev")
    c = item("CVE-2 — Acme Widget", "https://3", kind="kev")
    d = item("Windows", "https://4")
    alerts, rest = split_alerts([a, b, c, d])
    assert alerts == [a, b] and rest == [c, d]


def test_source_down_one_day_items_recovered():
    since = NOW - timedelta(hours=24)
    late = item("late", "https://late", 30)
    assert fresh([late], since, NOW, seen=set()) == [late]


def test_seen_links_excluded():
    since = NOW - timedelta(hours=24)
    assert fresh([item("a", "https://a", 2)], since, NOW, seen={"https://a"}) == []
