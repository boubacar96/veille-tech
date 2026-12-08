from datetime import datetime, timedelta, timezone

from veille import auth


def test_password_change_invalidates():
    old = auth.fingerprint("ancien", "secret")
    assert old == auth.fingerprint("ancien", "secret") and len(old) == 64
    assert old != auth.fingerprint("nouveau", "secret")
    assert old != auth.fingerprint("ancien", "autre-secret")
    assert auth.check_password("ancien", "ancien") is True
    assert auth.check_password("Ancien", "ancien") is False
    assert auth.check_password("", "ancien") is False


def test_limiter_per_ip():
    now = [datetime(2026, 12, 8, 9, tzinfo=timezone.utc)]
    limiter = auth.LoginLimiter(clock=lambda: now[0])
    for _ in range(5):
        assert limiter.allowed("9.9.9.9")
        limiter.failed("9.9.9.9")
    assert not limiter.allowed("9.9.9.9")
    assert limiter.allowed("8.8.8.8")
    now[0] += timedelta(minutes=14)
    assert not limiter.allowed("9.9.9.9")
    now[0] += timedelta(minutes=2)
    assert limiter.allowed("9.9.9.9")
    for _ in range(4):
        limiter.failed("7.7.7.7")
    limiter.succeeded("7.7.7.7")
    limiter.failed("7.7.7.7")
    assert limiter.allowed("7.7.7.7")


def test_client_ip_trusts_only_last_hop():
    assert auth.client_ip("10.0.0.2", "1.1.1.1, 2.2.2.2", 1) == "2.2.2.2"
    assert auth.client_ip("10.0.0.2", "1.1.1.1, 2.2.2.2", 2) == "1.1.1.1"
    assert auth.client_ip("10.0.0.2", "1.1.1.1, 2.2.2.2", 0) == "10.0.0.2"
    assert auth.client_ip("10.0.0.2", None, 1) == "10.0.0.2"
    assert auth.client_ip("10.0.0.2", "2.2.2.2", 3) == "10.0.0.2"  # fewer hops than proxies: not trusted
    assert auth.client_ip("10.0.0.2", " , ", 1) == "10.0.0.2"


def test_session_renewal_threshold():
    now = datetime(2026, 12, 8, tzinfo=timezone.utc)
    assert auth.SESSION_DAYS == 90 and auth.COOKIE == "veille_session"
    assert auth.needs_renewal(now + timedelta(days=79), now) is True
    assert auth.needs_renewal(now + timedelta(days=85), now) is False
