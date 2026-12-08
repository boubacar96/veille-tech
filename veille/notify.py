"""Decide whether this pass deserves a notification.

Passes run every 2 hours; notifying each time would get the notifications muted.
What is found outside the chosen hours waits for the next pass inside them.
"""
from datetime import datetime

MAX_PENDING = 50


def _plural(count: int, one: str, many: str) -> str:
    return f"{count} {one if count == 1 else many}"


def _names(titles: list[str]) -> str:
    rest = len(titles) - 1
    return titles[0] if rest == 0 else f"{titles[0]}, et {_plural(rest, 'autre', 'autres')}"


def decide(state: dict, now_local: datetime, prefs: dict,
           new_alerts: list[dict], new_items: int) -> tuple[dict | None, dict]:
    """Return (message or None, new state). A sent message empties what was pending."""
    pending = state.get("pending_alerts")
    pending = [t for t in pending if isinstance(t, str)] if isinstance(pending, list) else []
    for alert in new_alerts:
        if alert["title"] not in pending:
            pending.append(alert["title"])
    pending = pending[:MAX_PENDING]
    items = state.get("pending_items")
    items = (items if type(items) is int and items > 0 else 0) + max(0, new_items)
    summary_date = state.get("summary_date") if isinstance(state.get("summary_date"), str) else None
    today = now_local.date().isoformat()

    message = None
    if prefs["start"] <= now_local.hour <= prefs["end"]:
        if summary_date != today:
            nothing = "Rien d'urgent ce matin" if now_local.hour < 12 else "Rien d'urgent aujourd'hui"
            title = f"{_plural(len(pending), 'alerte', 'alertes')} à traiter" if pending else nothing
            message = {"title": title, "body": _names(pending) if pending else "Ton résumé du jour est prêt."}
            summary_date = today
        elif pending:
            message = {"title": _plural(len(pending), "nouvelle alerte", "nouvelles alertes"), "body": _names(pending)}
        elif prefs["mode"] == "all" and items:
            message = {"title": _plural(items, "nouvel article", "nouveaux articles"),
                       "body": "Ouvre l'application pour les lire."}
    if message:
        pending, items = [], 0
    return message, {"summary_date": summary_date, "pending_alerts": pending, "pending_items": items}
