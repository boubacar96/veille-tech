import json
import os
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

from veille.collect import collect
from veille.publish import pick_tip, write_digest
from veille.summarize import gemini_ask, summarize
from veille.triage import fresh, split_alerts

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "web" / "data"


def load(path: Path, default=None):
    return json.loads(path.read_text(encoding="utf-8")) if path.exists() else default


def main() -> int:
    sys.stdout.reconfigure(encoding="utf-8")
    now = datetime.now(timezone.utc)
    today = now.astimezone(ZoneInfo(os.environ.get("TIMEZONE", "Europe/Paris"))).date()
    sources = load(ROOT / "config" / "sources.json")
    items, failed = collect(sources)
    if len(failed) == len(sources):
        print("Toutes les sources sont en panne : aucun résumé publié.")
        return 1
    state = load(DATA / "state.json", {})
    since = datetime.fromisoformat(state["last_run"]) if state.get("last_run") else None
    seen = {link: day for link, day in state.get("seen", {}).items()
            if datetime.fromisoformat(day) > now - timedelta(days=10)}
    new_items = fresh(items, since, now, seen=set(seen))
    seen.update({it.link: now.isoformat(timespec="seconds") for it in new_items})
    alerts, others = split_alerts(new_items)
    digest = summarize(alerts, others, gemini_ask)
    digest.update(date=today.isoformat(), generated_at=now.isoformat(timespec="seconds"),
                  tip=pick_tip(load(ROOT / "config" / "tips.json"), today), failed_sources=failed)
    write_digest(DATA, digest)
    (DATA / "state.json").write_text(json.dumps({"last_run": now.isoformat(timespec="seconds"), "seen": seen}), encoding="utf-8")
    print(f"Résumé du {today} : {len(digest['alerts'])} alerte(s), {len(failed)} source(s) en panne.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
