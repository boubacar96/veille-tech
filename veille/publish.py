import json
import re
from datetime import date
from pathlib import Path

KEEP_DAYS = 7
DAY_FILE = re.compile(r"\d{4}-\d{2}-\d{2}\.json")


def _merge(new: list[dict], old: list[dict], limit: int | None) -> list[dict]:
    merged, seen = [], set()
    for entry in new + old:
        if entry["link"] not in seen:
            seen.add(entry["link"])
            merged.append(entry)
    return merged[:limit] if limit else merged


def _write_json(path: Path, data: dict) -> None:
    path.write_text(json.dumps(data, ensure_ascii=False, indent=1), encoding="utf-8")


def write_digest(data_dir: Path, digest: dict) -> None:
    data_dir.mkdir(parents=True, exist_ok=True)
    path = data_dir / f"{digest['date']}.json"
    if path.exists():  # second run the same day: keep what the first one found
        old = json.loads(path.read_text(encoding="utf-8"))
        digest = {**digest,
                  "alerts": _merge(digest["alerts"], old.get("alerts", []), None),
                  "sections": {c: _merge(digest["sections"].get(c, []), old.get("sections", {}).get(c, []), 3)
                               for c in digest["sections"]},
                  "ai": bool(digest["ai"] or old.get("ai"))}
    _write_json(path, digest)
    days = sorted((p.stem for p in data_dir.iterdir() if DAY_FILE.fullmatch(p.name)), reverse=True)
    for old_day in days[KEEP_DAYS:]:
        (data_dir / f"{old_day}.json").unlink()
    _write_json(data_dir / "index.json", {"days": days[:KEEP_DAYS]})


def pick_tip(tips: list[dict], day: date) -> dict:
    return tips[day.toordinal() % len(tips)]
