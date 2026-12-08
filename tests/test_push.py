import json

from pywebpush import WebPushException

from veille.keys import generate
from veille.push import message, send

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


def test_message_counts_alerts():
    assert message({"alerts": [{}, {}]}) == ("2 alertes à traiter", "Ton résumé du jour est prêt.")
    assert message({"alerts": []})[0] == "Rien d'urgent ce matin"


def test_generated_keys_work_with_pywebpush():
    from py_vapid import Vapid01
    private, public = generate()
    assert Vapid01.from_string(private).private_key is not None
    assert len(public) == 87


def test_send_keeps_notification_while_phone_sleeps():
    calls = []
    send("T", "B", SUB, "key", sender=lambda **kw: calls.append(kw))
    assert calls[0]["ttl"] == 12 * 3600
