import json
import os
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

from veille.collect import collect
from veille.notify import decide
from veille.publish import pick_tip, write_archive, write_digest
from veille.settings import active_sources, load_settings
from veille.summarize import gemini_ask, summarize
from veille.triage import fresh, split_alerts

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "web" / "data"
OUTBOX = ROOT / ".outbox.json"  # outside web/: never published


def load(path: Path, default=None):
    return json.loads(path.read_text(encoding="utf-8")) if path.exists() else default


def dump(path: Path, data) -> None:
    path.write_text(json.dumps(data, ensure_ascii=False, indent=1), encoding="utf-8")


def main() -> int:
    sys.stdout.reconfigure(encoding="utf-8")
    now = datetime.now(timezone.utc)
    local = now.astimezone(ZoneInfo(os.environ.get("TIMEZONE", "Europe/Paris")))
    today = local.date()
    OUTBOX.unlink(missing_ok=True)  # a message from an earlier pass must never be sent twice
    settings, warnings = load_settings(ROOT / "config" / "settings.json")
    sources = active_sources(settings)
    if not sources:
        warnings.append("Aucune source active : ajoute une source ou suis une rubrique dans les réglages.")
    items, failed = collect(sources)
    if sources and len(failed) == len(sources):
        print("Toutes les sources sont en panne : aucun résumé publié.")
        return 1
    state = load(DATA / "state.json", {})
    since = datetime.fromisoformat(state["last_run"]) if state.get("last_run") else None
    seen = {link: day for link, day in state.get("seen", {}).items()
            if datetime.fromisoformat(day) > now - timedelta(days=10)}
    new_items = fresh(items, since, now, seen=set(seen))
    seen.update({it.link: now.isoformat(timespec="seconds") for it in new_items})
    alerts, others = split_alerts(new_items)
    if new_items:
        digest = summarize(alerts, others, gemini_ask, settings["categories"])
    else:  # nothing new: no AI request, the free quota is small
        digest = {"alerts": [], "sections": {c["id"]: [] for c in settings["categories"] if c["followed"]},
                  "ai": True}
    digest.update(date=today.isoformat(), generated_at=now.isoformat(timespec="seconds"),
                  tip=pick_tip(load(ROOT / "config" / "tips.json"), today), failed_sources=failed,
                  warnings=warnings)
    write_digest(DATA, digest)
    write_archive(DATA, today.isoformat(), new_items)
    dump(DATA / "settings.json", settings)  # public copy read by the app
    shown = sum(len(entries) for entries in digest["sections"].values())
    message, notify = decide(state.get("notify") or {}, local, settings["notifications"], digest["alerts"], shown)
    if message:
        dump(OUTBOX, message)
    dump(DATA / "state.json", {"last_run": now.isoformat(timespec="seconds"), "seen": seen, "notify": notify})
    print(f"Passage du {local:%Y-%m-%d %H:%M} : {len(new_items)} nouveauté(s), {len(digest['alerts'])} alerte(s), "
          f"{len(failed)} source(s) en panne, notification : {'oui' if message else 'non'}.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
