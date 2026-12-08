import json
import re
from datetime import date
from pathlib import Path

from veille.models import Item
from veille.settings import ALERT_KINDS

KEEP_DAYS = 7
KEEP_ARCHIVE = 30
DAY_FILE = re.compile(r"\d{4}-\d{2}-\d{2}\.json")


def _merge(new: list[dict], old: list[dict]) -> list[dict]:
    merged, seen = [], set()
    for entry in new + old:
        if entry["link"] not in seen:
            seen.add(entry["link"])
            merged.append(entry)
    return merged


def _read_json(path: Path, default):
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return default


def _write_json(path: Path, data) -> None:
    path.write_text(json.dumps(data, ensure_ascii=False, indent=1), encoding="utf-8")


def _prune(folder: Path, keep: int) -> list[str]:
    """Delete the oldest day files of a folder; return the days kept, newest first."""
    if not folder.is_dir():
        return []
    days = sorted((p.stem for p in folder.iterdir() if DAY_FILE.fullmatch(p.name)), reverse=True)
    for old_day in days[keep:]:
        (folder / f"{old_day}.json").unlink()
    return days[:keep]


def _write_index(data_dir: Path) -> None:
    _write_json(data_dir / "index.json", {"days": _prune(data_dir, KEEP_DAYS),
                                          "archive": _prune(data_dir / "archive", KEEP_ARCHIVE)})


def write_digest(data_dir: Path, digest: dict) -> None:
    data_dir.mkdir(parents=True, exist_ok=True)
    path = data_dir / f"{digest['date']}.json"
    old = _read_json(path, None)
    if isinstance(old, dict):  # a later pass the same day adds to what the earlier ones found
        old_sections = old.get("sections", {})
        categories = list(digest["sections"]) + [c for c in old_sections if c not in digest["sections"]]
        digest = {**digest,
                  "alerts": _merge(digest["alerts"], old.get("alerts", [])),
                  "sections": {c: _merge(digest["sections"].get(c, []), old_sections.get(c, []))
                               for c in categories},
                  "ai": bool(digest["ai"] and old.get("ai"))}
    _write_json(path, digest)
    _write_index(data_dir)


def write_archive(data_dir: Path, day: str, items: list[Item]) -> None:
    """Every article kept that day, for the search done on the phone."""
    folder = data_dir / "archive"
    folder.mkdir(parents=True, exist_ok=True)
    path = folder / f"{day}.json"
    new = [{"title": it.title, "link": it.link, "source": it.source, "category": it.category,
            "summary": it.summary[:300], "published": it.published.isoformat() if it.published else None,
            "alert": it.kind in ALERT_KINDS} for it in items]
    old = _read_json(path, [])
    _write_json(path, _merge(new, old if isinstance(old, list) else []))
    _write_index(data_dir)


def pick_tip(tips: list[dict], day: date) -> dict:
    return tips[day.toordinal() % len(tips)]
