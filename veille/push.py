"""Send the notification decided by the last pass: python -m veille.push [--failure]"""
import json
import os
import sys
from pathlib import Path

from pywebpush import WebPushException, webpush

OUTBOX = Path(__file__).resolve().parent.parent / ".outbox.json"  # outside web/: never published


def send(title: str, body: str, subscription_json: str, private_key: str, sender=webpush) -> bool:
    if not subscription_json or not private_key:
        print("Notification non envoyée : abonnement ou clé absent (voir le README).")
        return False
    try:
        sender(subscription_info=json.loads(subscription_json),
               data=json.dumps({"title": title, "body": body}, ensure_ascii=False),
               vapid_private_key=private_key,
               ttl=12 * 3600,
               headers={"Urgency": "high"},
               vapid_claims={"sub": os.environ.get("VAPID_SUBJECT", "https://github.com")})
        return True
    except WebPushException as error:
        status = getattr(error.response, "status_code", None)
        if status in (404, 410):
            print("Abonnement expiré : réactive les notifications dans l'application "
                  "et remplace le secret PUSH_SUBSCRIPTION.")
        else:
            print(f"Notification refusée par le service push (code {status}).")
        return False
    except (ValueError, TypeError) as error:
        print(f"Notification non envoyée : secret mal formé ({type(error).__name__}).")
        return False


def read_outbox(path: Path) -> tuple[str, str] | None:
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
        title, body = data["title"], data["body"]
    except (OSError, ValueError, KeyError, TypeError):
        return None
    return (title, body) if isinstance(title, str) and isinstance(body, str) and title else None


def main(argv: list[str], outbox: Path = OUTBOX, sender=webpush) -> int:
    sys.stdout.reconfigure(encoding="utf-8")
    if "--failure" in argv:
        found = ("Veille tech : échec", "La vérification n'a pas pu aboutir. Voir GitHub Actions.")
    else:
        found = read_outbox(outbox)
    if found is None:
        print("Rien à notifier pour ce passage.")
        return 0
    send(*found, os.environ.get("PUSH_SUBSCRIPTION", ""), os.environ.get("VAPID_PRIVATE_KEY", ""), sender=sender)
    return 0  # a missed notification never fails the run: the digest is already published


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
