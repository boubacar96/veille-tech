from datetime import datetime

import pytest
import requests

from veille import deliver
from veille.db import Database
from veille.run import PassResult

PREFS = {"mode": "alerts", "start": 7, "end": 21}
SUB = '{"endpoint": "https://push.example/abc", "keys": {"p256dh": "x", "auth": "y"}}'


@pytest.fixture
def db(tmp_path):
    return Database(tmp_path / "veille.db")


class Reply:
    def __init__(self, body, status=200):
        self.body, self.status_code = body, status

    def json(self):
        return self.body

    def raise_for_status(self):
        if self.status_code >= 400:
            raise requests.HTTPError(str(self.status_code))


class Expo:
    """Records the calls and answers like the Expo push service."""

    def __init__(self, tickets=None, receipts=None, fail=False):
        self.calls, self.tickets, self.receipts, self.fail = [], tickets, receipts or {}, fail

    def __call__(self, url, json=None, headers=None, timeout=None):
        self.calls.append({"url": url, "json": json, "headers": headers or {}})
        if self.fail:
            raise requests.ConnectionError("hors ligne")
        if url == deliver.EXPO_RECEIPTS:
            return Reply({"data": self.receipts})
        tickets = self.tickets or [{"status": "ok", "id": f"r{i}"} for i, _ in enumerate(json)]
        return Reply({"data": tickets})


def web_ok(calls):
    def send(title, body, token, key, data=None):
        calls.append({"title": title, "body": body, "token": token, "key": key, "data": data})
        return True
    return send


MESSAGE = {"title": "1 nouvelle alerte", "body": "Faille", "link": "https://ex.org/a"}


def test_send_all_expo_and_web_payloads(db, monkeypatch):
    monkeypatch.delenv("EXPO_ACCESS_TOKEN", raising=False)
    db.add_device("expo", "ExponentPushToken[a]")
    db.add_device("web", SUB)
    expo, web = Expo(), []
    assert deliver.send_all(db, MESSAGE, web_send=web_ok(web), post=expo) is True
    assert expo.calls[0]["url"] == deliver.EXPO_SEND
    assert expo.calls[0]["json"] == [{"to": "ExponentPushToken[a]", "title": "1 nouvelle alerte", "body": "Faille",
                                      "data": {"link": "https://ex.org/a"}, "sound": "default", "priority": "high",
                                      "channelId": "alertes"}]
    assert web[0]["token"] == SUB and web[0]["data"] == {"link": "https://ex.org/a"}
    assert web[0]["key"] == deliver.vapid_keys(db)[0]
    assert db.pending_receipts() == {"r0": "ExponentPushToken[a]"}


def test_expo_sent_in_batches_of_100(db):
    for i in range(150):
        db.add_device("expo", f"ExponentPushToken[{i}]")
    expo = Expo()
    assert deliver.send_all(db, {"title": "T", "body": "B"}, post=expo) is True
    assert [len(c["json"]) for c in expo.calls] == [100, 50]
    assert expo.calls[0]["json"][0]["data"] == {}


def test_expo_token_header_optional(db, monkeypatch):
    db.add_device("expo", "ExponentPushToken[a]")
    monkeypatch.delenv("EXPO_ACCESS_TOKEN", raising=False)
    expo = Expo()
    deliver.send_all(db, MESSAGE, post=expo)
    assert "Authorization" not in expo.calls[0]["headers"]
    monkeypatch.setenv("EXPO_ACCESS_TOKEN", "secret")
    deliver.send_all(db, MESSAGE, post=expo)
    assert expo.calls[1]["headers"]["Authorization"] == "Bearer secret"


def test_device_not_registered_removed(db):
    db.add_device("expo", "ExponentPushToken[old]")
    db.add_device("expo", "ExponentPushToken[ok]")
    gone = {"status": "error", "message": "x", "details": {"error": "DeviceNotRegistered"}}
    expo = Expo(tickets=[gone, {"status": "ok", "id": "r1"}])
    assert deliver.send_all(db, MESSAGE, post=expo) is True
    assert [d["token"] for d in db.devices()] == ["ExponentPushToken[ok]"]
    # later the receipt says the second phone was uninstalled too
    receipts = Expo(receipts={"r1": gone})
    deliver.check_receipts(db, post=receipts)
    assert receipts.calls[0]["json"] == {"ids": ["r1"]}
    assert db.devices() == [] and db.pending_receipts() == {}


def test_receipts_ok_cleared_and_unknown_kept(db):
    db.add_device("expo", "ExponentPushToken[a]")
    db.add_receipts(["r1", "r2"], {"r1": "ExponentPushToken[a]", "r2": "ExponentPushToken[a]"})
    deliver.check_receipts(db, post=Expo(receipts={"r1": {"status": "ok"}}))
    assert db.pending_receipts() == {"r2": "ExponentPushToken[a]"}
    deliver.check_receipts(db, post=Expo(fail=True))  # offline: nothing lost
    assert db.pending_receipts() == {"r2": "ExponentPushToken[a]"}
    assert len(db.devices()) == 1


def test_web_gone_removed(db):
    db.add_device("web", SUB)
    assert deliver.send_all(db, MESSAGE, web_send=lambda *a, **k: "gone") is False
    assert db.devices() == []


def test_no_devices_counts_as_sent(db):
    expo = Expo()
    assert deliver.send_all(db, MESSAGE, post=expo) is True
    assert expo.calls == []


def test_all_refused_keeps_pending(db):
    db.add_device("expo", "ExponentPushToken[a]")
    db.add_device("web", SUB)
    refused = dict(web_send=lambda *a, **k: False, post=Expo(fail=True))
    result = PassResult(ok=True, new_items=1, alerts=[{"title": "Faille", "link": "https://ex.org/a"}])
    deliver.notify_after_pass(db, result, datetime(2026, 12, 8, 11), PREFS,
                              send=lambda d, m: deliver.send_all(d, m, **refused))
    held = db.get_state("notify")  # nothing marked as sent: the next pass tries again
    assert held["summary_date"] is None and held["pending_alerts"] == [{"title": "Faille", "link": "https://ex.org/a"}]
    sent = []
    deliver.notify_after_pass(db, PassResult(ok=True), datetime(2026, 12, 8, 13), PREFS,
                              send=lambda d, m: sent.append(m) or True)
    assert sent[0]["title"] == "1 alerte à traiter" and sent[0]["link"] == "https://ex.org/a"
    assert db.get_state("notify")["pending_alerts"] == []


def test_failure_notified_once_before_ten(db):
    sent = []
    send = lambda d, m: sent.append(m) or True  # noqa: E731
    deliver.notify_after_pass(db, PassResult(ok=False), datetime(2026, 12, 8, 7, 5), PREFS, send=send)
    deliver.notify_after_pass(db, PassResult(ok=False), datetime(2026, 12, 8, 9, 5), PREFS, send=send)
    deliver.notify_after_pass(db, PassResult(ok=False), datetime(2026, 12, 9, 11, 5), PREFS, send=send)
    assert len(sent) == 1 and "échec" in sent[0]["title"]
    deliver.notify_after_pass(db, PassResult(ok=False), datetime(2026, 12, 9, 7, 5), PREFS, send=send)
    assert len(sent) == 2
    assert db.get_state("notify") is None  # a failed pass leaves the alert state alone


def test_vapid_keys_generated_once(db):
    first = deliver.vapid_keys(db)
    assert deliver.vapid_keys(db) == first and len(first[1]) == 87
