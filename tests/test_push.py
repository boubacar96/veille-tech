import json

from pywebpush import WebPushException

from veille.keys import generate
from veille.push import main, send

SUB = json.dumps({"endpoint": "https://push.example/abc", "keys": {"p256dh": "x", "auth": "y"}})


class Gone:
    status_code = 410


def test_missing_subscription_returns_false():
    assert send("t", "b", "", "key") is False


def test_expired_subscription_returns_false(capsys):
    def sender(**kwargs):
        raise WebPushException("gone", response=Gone())

    assert send("t", "b", SUB, "key", sender=sender) is False
    out = capsys.readouterr().out
    assert "réactive les notifications" in out and "push.example" not in out


def test_send_passes_payload():
    calls = []
    assert send("Titre", "Corps", SUB, "key", sender=lambda **kw: calls.append(kw)) is True
    assert json.loads(calls[0]["data"]) == {"title": "Titre", "body": "Corps"}
    assert calls[0]["subscription_info"]["endpoint"] == "https://push.example/abc"


def test_push_sends_outbox(tmp_path, monkeypatch):
    monkeypatch.setenv("PUSH_SUBSCRIPTION", SUB)
    monkeypatch.setenv("VAPID_PRIVATE_KEY", "key")
    outbox = tmp_path / ".outbox.json"
    outbox.write_text(json.dumps({"title": "1 nouvelle alerte", "body": "Faille é"}), encoding="utf-8")
    calls = []
    assert main([], outbox=outbox, sender=lambda **kw: calls.append(kw)) == 0
    assert json.loads(calls[0]["data"]) == {"title": "1 nouvelle alerte", "body": "Faille é"}


def test_push_no_outbox_sends_nothing(tmp_path, monkeypatch):
    monkeypatch.setenv("PUSH_SUBSCRIPTION", SUB)
    monkeypatch.setenv("VAPID_PRIVATE_KEY", "key")
    calls = []
    assert main([], outbox=tmp_path / ".outbox.json", sender=lambda **kw: calls.append(kw)) == 0
    (tmp_path / ".outbox.json").write_text("{oops", encoding="utf-8")
    assert main([], outbox=tmp_path / ".outbox.json", sender=lambda **kw: calls.append(kw)) == 0
    assert calls == []
    assert main(["--failure"], outbox=tmp_path / "absent", sender=lambda **kw: calls.append(kw)) == 0
    assert "échec" in json.loads(calls[0]["data"])["title"]


def test_generated_keys_work_with_pywebpush():
    from py_vapid import Vapid01
    private, public = generate()
    assert Vapid01.from_string(private).private_key is not None
    assert len(public) == 87


def test_send_keeps_notification_while_phone_sleeps():
    calls = []
    send("T", "B", SUB, "key", sender=lambda **kw: calls.append(kw))
    assert calls[0]["ttl"] == 12 * 3600


class Busy:
    status_code = 503


def test_transient_refusal_is_retried():
    calls = []

    def sender(**kwargs):
        calls.append(kwargs)
        if len(calls) < 3:
            raise WebPushException("busy", response=Busy())

    assert send("t", "b", SUB, "key", sender=sender, wait=lambda seconds: None) is True
    assert len(calls) == 3


def test_expired_subscription_is_not_retried():
    calls = []

    def sender(**kwargs):
        calls.append(kwargs)
        raise WebPushException("gone", response=Gone())

    assert send("t", "b", SUB, "key", sender=sender, wait=lambda seconds: None) is False
    assert len(calls) == 1


def test_empty_subject_falls_back(monkeypatch):
    monkeypatch.setenv("VAPID_SUBJECT", "")  # the Pages address is empty when the deploy failed
    calls = []
    send("t", "b", SUB, "key", sender=lambda **kw: calls.append(kw))
    assert calls[0]["vapid_claims"]["sub"] == "https://github.com"
