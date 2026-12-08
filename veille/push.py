"""Send today's notification: python -m veille.push [--failure]"""
import json
import os
import sys
from pathlib import Path

from pywebpush import WebPushException, webpush

DATA = Path(__file__).resolve().parent.parent / "web" / "data"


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


def message(digest: dict) -> tuple[str, str]:
    count = len(digest.get("alerts", []))
    title = "Rien d'urgent ce matin" if count == 0 else f"{count} alerte{'s' if count > 1 else ''} à traiter"
    return title, "Ton résumé du jour est prêt."


def main(argv: list[str]) -> int:
    sys.stdout.reconfigure(encoding="utf-8")
    if "--failure" in argv:
        title, body = "Veille tech : échec", "Le résumé du jour n'a pas pu être produit. Voir GitHub Actions."
    else:
        days = json.loads((DATA / "index.json").read_text(encoding="utf-8"))["days"]
        title, body = message(json.loads((DATA / f"{days[0]}.json").read_text(encoding="utf-8")))
    send(title, body, os.environ.get("PUSH_SUBSCRIPTION", ""), os.environ.get("VAPID_PRIVATE_KEY", ""))
    return 0  # a missed notification never fails the run: the digest is already published


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
