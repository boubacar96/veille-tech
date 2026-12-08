"""Send the decided notification to every registered phone and browser."""
import os
from datetime import datetime

import requests

from veille import push
from veille.keys import generate
from veille.notify import decide, hold

EXPO_SEND = "https://exp.host/--/api/v2/push/send"
EXPO_RECEIPTS = "https://exp.host/--/api/v2/push/getReceipts"
BATCH = 100
FAILURE = {"title": "Veille tech : échec",
           "body": "La vérification n'a pas pu aboutir. Le serveur réessaiera au prochain passage."}


def vapid_keys(db) -> tuple[str, str]:
    """(private, public), created the first time they are needed and kept in the state."""
    keys = db.get_state("vapid")
    if not (isinstance(keys, list) and len(keys) == 2 and all(isinstance(k, str) for k in keys)):
        keys = list(generate())
        db.set_state("vapid", keys)
    return keys[0], keys[1]


def _headers() -> dict:
    headers = {"Accept": "application/json", "Content-Type": "application/json"}
    token = os.environ.get("EXPO_ACCESS_TOKEN")
    if token:
        headers["Authorization"] = f"Bearer {token}"
    return headers


def _gone(ticket) -> bool:
    return (isinstance(ticket, dict) and ticket.get("status") == "error"
            and isinstance(ticket.get("details"), dict)
            and ticket["details"].get("error") == "DeviceNotRegistered")


def _send_expo(db, tokens: list[str], message: dict, post) -> bool:
    accepted = False
    data = {"link": message["link"]} if message.get("link") else {}
    for start in range(0, len(tokens), BATCH):
        batch = tokens[start:start + BATCH]
        body = [{"to": t, "title": message["title"], "body": message["body"], "data": data,
                 "sound": "default", "priority": "high",
                 "channelId": "alertes"} for t in batch]  # the high-importance channel the app creates
        try:
            reply = post(EXPO_SEND, json=body, headers=_headers(), timeout=30)
            reply.raise_for_status()
            tickets = reply.json().get("data")
        except (requests.RequestException, ValueError, AttributeError):
            print("Notification non envoyée : service Expo injoignable.")
            continue
        if not isinstance(tickets, list):
            continue
        receipts = {}
        for token, ticket in zip(batch, tickets):
            if isinstance(ticket, dict) and ticket.get("status") == "ok":
                accepted = True
                if isinstance(ticket.get("id"), str):
                    receipts[ticket["id"]] = token
            elif _gone(ticket):
                db.remove_device(token)
        if receipts:
            db.add_receipts(list(receipts), receipts)
    return accepted


def send_all(db, message: dict, *, web_send=push.send, post=requests.post) -> bool:
    """True if at least one device accepted the message, or if there is no device at all."""
    devices = db.devices()
    if not devices:
        return True
    accepted = False
    expo = [d["token"] for d in devices if d["kind"] == "expo"]
    if expo:
        accepted = _send_expo(db, expo, message, post)
    web = [d["token"] for d in devices if d["kind"] == "web"]
    if web:
        private, _ = vapid_keys(db)
        data = {"link": message["link"]} if message.get("link") else None
        for token in web:
            outcome = web_send(message["title"], message["body"], token, private, data=data)
            if outcome == "gone":
                db.remove_device(token)
            elif outcome is True:
                accepted = True
    return accepted


def check_receipts(db, post=requests.post) -> None:
    """Read back Expo receipts: phones where the app was uninstalled are forgotten."""
    pending = db.pending_receipts()
    ids = list(pending)
    for start in range(0, len(ids), 1000):
        batch = ids[start:start + 1000]
        try:
            reply = post(EXPO_RECEIPTS, json={"ids": batch}, headers=_headers(), timeout=30)
            reply.raise_for_status()
            receipts = reply.json().get("data")
        except (requests.RequestException, ValueError, AttributeError):
            return  # try again after the next pass
        if not isinstance(receipts, dict):
            return
        done = [i for i in batch if i in receipts]
        for i in done:
            if _gone(receipts[i]):
                db.remove_device(pending[i])
        db.clear_receipts(done)


def notify_after_pass(db, result, now_local: datetime, prefs: dict, *, send=send_all) -> None:
    """Notify what the pass found; nothing is forgotten unless the message was delivered."""
    if not result.ok:
        today = now_local.date().isoformat()
        if now_local.hour < 10 and db.get_state("failure_notified") != today and send(db, dict(FAILURE)):
            db.set_state("failure_notified", today)
        return
    state = db.get_state("notify")
    state = state if isinstance(state, dict) else {}
    message, new_state = decide(state, now_local, prefs, result.alerts, result.new_items)
    if message is not None and not send(db, message):
        new_state = hold(state, result.alerts, result.new_items)  # refused everywhere: try again next pass
    db.set_state("notify", new_state)
