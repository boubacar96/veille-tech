import json
from datetime import date

from datetime import datetime, timezone

from veille.models import Item
from veille.publish import pick_tip, write_archive, write_digest


def digest(day, links=("https://a",), ai=True):
    entries = [{"title": l, "summary": "", "action": "", "link": l, "source": "S"} for l in links]
    return {"date": day, "generated_at": f"{day}T06:00:00+00:00", "alerts": [],
            "sections": {"securite": entries, "systeme": [], "ia": [], "dev": [], "maintenance": []},
            "ai": ai, "tip": {"text": "t", "source_name": "s", "source_url": "https://s"}, "failed_sources": []}


def test_keeps_seven_days(tmp_path):
    for d in range(1, 9):
        write_digest(tmp_path, digest(f"2026-12-0{d}"))
    index = json.loads((tmp_path / "index.json").read_text(encoding="utf-8"))
    assert index["days"] == [f"2026-12-0{d}" for d in range(8, 1, -1)]
    assert not (tmp_path / "2026-12-01.json").exists()
    assert len(list(tmp_path.glob("2026-*.json"))) == 7


def read(path):
    return json.loads(path.read_text(encoding="utf-8"))


def test_rerun_same_day_merges(tmp_path):
    write_digest(tmp_path, digest("2026-12-08", ("https://a", "https://b")))
    write_digest(tmp_path, digest("2026-12-08", ("https://c", "https://a", "https://d")))
    saved = read(tmp_path / "2026-12-08.json")
    assert [e["link"] for e in saved["sections"]["securite"]] == ["https://c", "https://a", "https://d", "https://b"]


def test_merge_not_capped(tmp_path):
    for n in range(4):  # four passes, three new articles each
        write_digest(tmp_path, digest("2026-12-08", [f"https://{n}/{i}" for i in range(3)]))
    assert len(read(tmp_path / "2026-12-08.json")["sections"]["securite"]) == 12


def test_rerun_ai_flag_is_and(tmp_path):
    write_digest(tmp_path, digest("2026-12-08"))
    write_digest(tmp_path, digest("2026-12-08", ("https://b",), ai=False))
    write_digest(tmp_path, digest("2026-12-08", ("https://c",)))
    assert read(tmp_path / "2026-12-08.json")["ai"] is False


def test_rerun_keeps_entries_of_a_category_removed_since(tmp_path):
    write_digest(tmp_path, digest("2026-12-08"))
    later = digest("2026-12-08", ())
    later["sections"] = {"jeux": [{"title": "j", "summary": "", "action": "", "link": "https://j", "source": "S"}]}
    write_digest(tmp_path, later)
    sections = read(tmp_path / "2026-12-08.json")["sections"]
    assert list(sections)[0] == "jeux" and sections["securite"][0]["link"] == "https://a"


def article(n, kind="news", text="Texte"):
    return Item(f"Titre {n}", f"https://ex.org/{n}", text, datetime(2026, 12, 8, 6, tzinfo=timezone.utc),
                "Src", "dev", kind)


def test_archive_merges_by_link(tmp_path):
    write_archive(tmp_path, "2026-12-08", [article(1), article(2, "kev", "x" * 400)])
    write_archive(tmp_path, "2026-12-08", [article(2, "kev"), article(3)])
    saved = read(tmp_path / "archive" / "2026-12-08.json")
    assert [e["link"] for e in saved] == ["https://ex.org/2", "https://ex.org/3", "https://ex.org/1"]
    assert saved[2] == {"title": "Titre 1", "link": "https://ex.org/1", "source": "Src", "category": "dev",
                        "summary": "Texte", "published": "2026-12-08T06:00:00+00:00", "alert": False}
    assert saved[0]["alert"] is True
    write_archive(tmp_path, "2026-12-08", [article(4, text="y" * 400)])
    assert len(read(tmp_path / "archive" / "2026-12-08.json")[0]["summary"]) == 300


def test_archive_keeps_thirty_days(tmp_path):
    write_digest(tmp_path, digest("2026-12-08"))
    for d in range(1, 32):
        write_archive(tmp_path, f"2026-10-{d:02d}", [article(d)])
    index = read(tmp_path / "index.json")
    assert index["days"] == ["2026-12-08"]
    assert len(index["archive"]) == 30 and index["archive"][0] == "2026-10-31"
    assert not (tmp_path / "archive" / "2026-10-01.json").exists()
    write_archive(tmp_path, "2026-12-08", [])  # a pass with nothing new still lists the day
    assert read(tmp_path / "index.json")["archive"][0] == "2026-12-08"


def test_tip_deterministic():
    tips = [{"text": str(i)} for i in range(5)]
    day = date(2026, 12, 8)
    assert pick_tip(tips, day) == pick_tip(tips, day) == tips[day.toordinal() % 5]
