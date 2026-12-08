"""Password check, session fingerprint and protection against password guessing."""
import hashlib
import hmac
from collections import deque
from datetime import datetime, timedelta, timezone
from threading import Lock

SESSION_DAYS = 90
RENEW_BELOW = timedelta(days=80)
COOKIE = "veille_session"


def fingerprint(password: str, secret: str) -> str:
    """Stored with each session: changing APP_PASSWORD makes every old session useless."""
    return hmac.new(secret.encode(), password.encode(), hashlib.sha256).hexdigest()


def check_password(given: str, expected: str) -> bool:
    return hmac.compare_digest(given.encode(), expected.encode())


def needs_renewal(expires: datetime, now: datetime) -> bool:
    return expires - now < RENEW_BELOW


class LoginLimiter:
    """At most max_failures wrong passwords per address within the window."""

    def __init__(self, max_failures: int = 5, window: timedelta = timedelta(minutes=15),
                 clock=lambda: datetime.now(timezone.utc)):
        self.max_failures, self.window, self.clock = max_failures, window, clock
        self._failures: dict[str, deque] = {}
        self._lock = Lock()

    def _recent(self, ip: str) -> deque:
        limit = self.clock() - self.window
        times = self._failures.get(ip, deque())
        while times and times[0] <= limit:
            times.popleft()
        if not times:
            self._failures.pop(ip, None)
        return times

    def allowed(self, ip: str) -> bool:
        with self._lock:
            return len(self._recent(ip)) < self.max_failures

    def failed(self, ip: str) -> None:
        with self._lock:
            times = self._recent(ip)
            times.append(self.clock())
            self._failures[ip] = times

    def succeeded(self, ip: str) -> None:
        with self._lock:
            self._failures.pop(ip, None)


def client_ip(peer: str, forwarded_for: str | None, trusted_proxies: int) -> str:
    """Trust only the hops our own proxies added: the n-th address from the right."""
    if trusted_proxies <= 0 or not forwarded_for:
        return peer
    hops = [h.strip() for h in forwarded_for.split(",") if h.strip()]
    if len(hops) < trusted_proxies:
        return peer
    return hops[-trusted_proxies]
