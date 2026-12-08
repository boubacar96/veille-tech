"""Decide whether this pass deserves a notification.

Passes run every 2 hours; notifying each time would get the notifications muted.
What is found outside the chosen hours waits for the next pass inside them.
"""
from datetime import datetime

MAX_PENDING = 50


def _plural(count: int, one: str, many: str) -> str:
    return f"{count} {one if count == 1 else many}"


def _names(alerts: list[dict]) -> str:
    rest = len(alerts) - 1
    first = alerts[0]["title"]
    return first if rest == 0 else f"{first}, et {_plural(rest, 'autre', 'autres')}"


def _pending(raw) -> list[dict]:
    """Pending alerts as {title, link}; v2 kept bare titles, which are still read."""
    out = []
    for item in raw if isinstance(raw, list) else []:
        if isinstance(item, str):
            out.append({"title": item, "link": ""})
        elif isinstance(item, dict) and isinstance(item.get("title"), str):
            link = item.get("link")
            out.append({"title": item["title"], "link": link if isinstance(link, str) else ""})
    return out


def _with_link(message: dict, pending: list[dict]) -> dict:
    if len(pending) == 1 and pending[0]["link"]:
        message["link"] = pending[0]["link"]
    return message


def hold(state: dict, new_alerts: list[dict], new_items: int) -> dict:
    """The state with this pass's finds added, nothing sent: used when no device took the message."""
    pending = _pending(state.get("pending_alerts"))
    for alert in new_alerts:
        if all(p["title"] != alert["title"] for p in pending):
            pending.append({"title": alert["title"], "link": alert.get("link") or ""})
    items = state.get("pending_items")
    items = (items if type(items) is int and items > 0 else 0) + max(0, new_items)
    summary_date = state.get("summary_date") if isinstance(state.get("summary_date"), str) else None
    return {"summary_date": summary_date, "pending_alerts": pending[:MAX_PENDING], "pending_items": items}


def decide(state: dict, now_local: datetime, prefs: dict,
           new_alerts: list[dict], new_items: int) -> tuple[dict | None, dict]:
    """Return (message or None, new state). A sent message empties what was pending."""
    held = hold(state, new_alerts, new_items)
    pending, items, summary_date = held["pending_alerts"], held["pending_items"], held["summary_date"]
    today = now_local.date().isoformat()

    message = None
    if prefs["start"] <= now_local.hour <= prefs["end"]:
        if summary_date != today:
            nothing = "Rien d'urgent ce matin" if now_local.hour < 12 else "Rien d'urgent aujourd'hui"
            title = f"{_plural(len(pending), 'alerte', 'alertes')} à traiter" if pending else nothing
            message = _with_link({"title": title,
                                  "body": _names(pending) if pending else "Ton résumé du jour est prêt."}, pending)
            summary_date = today
        elif pending:
            message = _with_link({"title": _plural(len(pending), "nouvelle alerte", "nouvelles alertes"),
                                  "body": _names(pending)}, pending)
        elif prefs["mode"] == "all" and items:
            message = {"title": _plural(items, "nouvel article", "nouveaux articles"),
                       "body": "Ouvre l'application pour les lire."}
    if message:
        pending, items = [], 0
    return message, {"summary_date": summary_date, "pending_alerts": pending, "pending_items": items}
