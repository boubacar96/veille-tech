import socket

import pytest

from veille.netguard import BlockedAddress, check_host, probe_feed, safe_fetch

RSS = b'<?xml version="1.0"?><rss><channel><item><title>T</title><link>https://e.org/1</link></item></channel></rss>'


def resolver(*addresses):
    def resolve(host, port, *args, **kwargs):
        return [(socket.AF_INET6 if ":" in a else socket.AF_INET, socket.SOCK_STREAM, 6, "", (a, port))
                for a in addresses]
    return resolve


class Response:
    def __init__(self, status=200, body=b"", location=None):
        self.status_code, self._body = status, body
        self.headers = {"Location": location} if location else {}
        self.is_redirect = location is not None

    def iter_content(self, chunk_size):
        for i in range(0, len(self._body), chunk_size):
            yield self._body[i:i + chunk_size]

    def raise_for_status(self):
        if self.status_code >= 400:
            raise RuntimeError(self.status_code)

    def close(self):
        pass


def test_blocks_private_and_loopback():
    for address in ("127.0.0.1", "10.0.0.5", "169.254.169.254", "::1", "192.168.1.1", "fd00::1", "0.0.0.0",
                    "100.64.0.1", "::ffff:127.0.0.1"):
        with pytest.raises(BlockedAddress):
            check_host("intranet.example", resolve=resolver(address))
    with pytest.raises(BlockedAddress):  # one bad address among good ones is enough
        check_host("mix.example", resolve=resolver("93.184.215.14", "10.1.1.1"))
    check_host("example.org", resolve=resolver("93.184.215.14"))


def test_blocks_redirect_to_internal():
    calls = []

    def get(url, **kwargs):
        calls.append(url)
        return Response(302, location="http://127.0.0.1/admin") if len(calls) == 1 else Response(200, RSS)

    def resolve(host, port, *a, **k):
        return resolver("127.0.0.1" if host == "127.0.0.1" else "93.184.215.14")(host, port)

    with pytest.raises(BlockedAddress):
        safe_fetch("https://ok.example/feed", get=get, resolve=resolve)
    assert calls == ["https://ok.example/feed"]


def test_follows_safe_redirects_and_limits():
    hops = iter([Response(301, location="/rss"), Response(200, RSS)])
    body = safe_fetch("https://ok.example/feed", get=lambda url, **k: next(hops), resolve=resolver("93.184.215.14"))
    assert body == RSS
    loop = lambda url, **k: Response(302, location="https://ok.example/again")
    with pytest.raises(ValueError):
        safe_fetch("https://ok.example/feed", get=loop, resolve=resolver("93.184.215.14"))


def test_rejects_non_http_and_oversize():
    for url in ("file:///etc/passwd", "ftp://x.example/f", "javascript:alert(1)", "https://"):
        with pytest.raises(ValueError):
            safe_fetch(url, get=lambda *a, **k: Response(200, RSS), resolve=resolver("93.184.215.14"))
    big = Response(200, b"x" * (5 * 1024 * 1024 + 10))
    with pytest.raises(ValueError):
        safe_fetch("https://ok.example/big", get=lambda url, **k: big, resolve=resolver("93.184.215.14"))


def test_probe_feed_states():
    ok = resolver("93.184.215.14")
    assert probe_feed("https://ok.example/feed", get=lambda url, **k: Response(200, RSS), resolve=ok) == "valid"
    html = Response(200, b"<html><body>Bonjour</body></html>")
    assert probe_feed("https://ok.example/", get=lambda url, **k: html, resolve=ok) == "not-a-feed"
    assert probe_feed("https://ok.example/", get=lambda url, **k: Response(503), resolve=ok) == "unreachable"

    def down(url, **k):
        raise ConnectionError("down")

    assert probe_feed("https://ok.example/", get=down, resolve=ok) == "unreachable"
    assert probe_feed("http://intranet/", get=down, resolve=resolver("10.0.0.1")) == "blocked"
    assert probe_feed("ftp://x/", get=down, resolve=ok) == "blocked"
