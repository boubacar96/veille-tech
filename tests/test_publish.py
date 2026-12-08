import json
from datetime import date

from veille.publish import pick_tip, write_digest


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


def test_rerun_same_day_merges(tmp_path):
    write_digest(tmp_path, digest("2026-12-08", ("https://a", "https://b")))
    write_digest(tmp_path, digest("2026-12-08", ("https://c", "https://a", "https://d"), ai=False))
    saved = json.loads((tmp_path / "2026-12-08.json").read_text(encoding="utf-8"))
    assert [e["link"] for e in saved["sections"]["securite"]] == ["https://c", "https://a", "https://d"]
    write_digest(tmp_path, digest("2026-12-08", ()))
    saved = json.loads((tmp_path / "2026-12-08.json").read_text(encoding="utf-8"))
    assert len(saved["sections"]["securite"]) == 3
    assert saved["ai"] is True


def test_tip_deterministic():
    tips = [{"text": str(i)} for i in range(5)]
    day = date(2026, 12, 8)
    assert pick_tip(tips, day) == pick_tip(tips, day) == tips[day.toordinal() % 5]
