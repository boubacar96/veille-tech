"""One pass: read the sources, keep what is new, summarize, store. Notifications are decided elsewhere."""
import json
from dataclasses import dataclass, field
from datetime import date, datetime
from pathlib import Path
from zoneinfo import ZoneInfo

from veille.collect import collect, fetch_url
from veille.settings import active_sources, validate_settings
from veille.summarize import gemini_ask, summarize
from veille.triage import fresh, split_alerts

TIPS = Path(__file__).resolve().parent.parent / "config" / "tips.json"


@dataclass
class PassResult:
    ok: bool
    new_items: int = 0
    alerts: list[dict] = field(default_factory=list)
    shown: int = 0
    failed: list[str] = field(default_factory=list)


def pick_tip(tips: list[dict], day: date) -> dict:
    return tips[day.toordinal() % len(tips)]


def run_pass(db, now: datetime, *, fetch=fetch_url, ask=gemini_ask, tz: ZoneInfo) -> PassResult:
    local = now.astimezone(tz)
    today = local.date()
    settings, warnings = validate_settings(db.get_settings()[0])
    sources = active_sources(settings)
    if not sources:
        warnings.append("Aucune source active : ajoute une source ou suis une rubrique dans les réglages.")
    items, failed = collect(sources, fetch)
    if sources and len(failed) == len(sources):
        db.record_run(now, False, failed, warnings, 0)
        print("Toutes les sources sont en panne : aucun résumé publié.")
        return PassResult(ok=False, failed=failed)
    # A pass where every source was down must not move the window, or a long outage loses its first articles.
    new_items = fresh(items, db.last_success(), now, seen=db.seen_links())
    alerts, others = split_alerts(new_items)
    if new_items:
        digest = summarize(alerts, others, ask, settings["categories"])
    else:  # nothing new: no AI request, the free quota is small
        digest = {"alerts": [], "sections": {c["id"]: [] for c in settings["categories"] if c["followed"]},
                  "ai": True}
    digest.update(date=today.isoformat(), generated_at=now.isoformat(timespec="seconds"),
                  tip=pick_tip(json.loads(TIPS.read_text(encoding="utf-8")), today),
                  failed_sources=failed, warnings=warnings)
    db.merge_digest(today.isoformat(), digest)
    db.add_archive(today.isoformat(), new_items)
    # Only once stored: a pass cut short (redeploy during the AI summary) leaves them new for the next one.
    db.mark_seen([it.link for it in new_items], now)
    db.record_run(now, True, failed, warnings, len(new_items))
    shown = sum(len(entries) for entries in digest["sections"].values())
    print(f"Passage du {local:%Y-%m-%d %H:%M} : {len(new_items)} nouveauté(s), {len(digest['alerts'])} alerte(s), "
          f"{len(failed)} source(s) en panne.")
    return PassResult(ok=True, new_items=len(new_items), alerts=digest["alerts"], shown=shown, failed=failed)
