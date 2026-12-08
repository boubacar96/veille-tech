"""Send one Web Push notification to one browser subscription."""
import json
import os
import time
from typing import Literal

from pywebpush import WebPushException, webpush


def send(title: str, body: str, subscription_json: str, private_key: str, sender=webpush,
         wait=time.sleep, data: dict | None = None) -> bool | Literal["gone"]:
    """True when accepted, "gone" when the browser dropped the subscription, False otherwise."""
    if not subscription_json or not private_key:
        return False
    payload = {"title": title, "body": body, **(data or {})}
    for attempt in range(3):
        try:
            sender(subscription_info=json.loads(subscription_json),
                   data=json.dumps(payload, ensure_ascii=False),
                   vapid_private_key=private_key,
                   ttl=12 * 3600,
                   headers={"Urgency": "high"},
                   vapid_claims={"sub": os.environ.get("VAPID_SUBJECT") or "https://github.com"})
            return True
        except WebPushException as error:
            status = getattr(error.response, "status_code", None)
            if status in (404, 410):
                return "gone"
            if attempt == 2 or (status is not None and status < 500 and status != 429):
                print(f"Notification refusée par le service push (code {status}).")
                return False
            wait(5 * (attempt + 1))  # busy push service: try again
        except (ValueError, TypeError) as error:
            print(f"Notification non envoyée : abonnement mal formé ({type(error).__name__}).")
            return False
    return False
