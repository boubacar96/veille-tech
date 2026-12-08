"""Fetch feeds without letting a source reach the server's own network.

The server runs inside Coolify's network: a source pointing at 127.0.0.1, a private
range or a cloud metadata address must never be fetched, not even through a redirect.
"""
import ipaddress
import socket
from urllib.parse import urljoin, urlsplit

import requests

MAX_BYTES = 5 * 1024 * 1024
MAX_REDIRECTS = 5
HEADERS = {"User-Agent": "veille-tech/3.0"}


class BadUrl(ValueError):
    """Not an http(s) address."""


class BlockedAddress(ValueError):
    """The address leads to a private, local or internal network."""


class TooLarge(ValueError):
    """The answer is bigger than a feed should be."""


def _blocked(address: str) -> bool:
    ip = ipaddress.ip_address(address.split("%")[0])
    if isinstance(ip, ipaddress.IPv6Address) and ip.ipv4_mapped:
        ip = ip.ipv4_mapped
    return not ip.is_global or ip.is_multicast


def check_host(host: str, resolve=socket.getaddrinfo) -> None:
    try:
        infos = resolve(host, 443, 0, socket.SOCK_STREAM)
    except OSError as error:
        raise ConnectionError(f"Nom introuvable : {host}") from error
    if not infos or any(_blocked(info[4][0]) for info in infos):
        raise BlockedAddress(host)


def _split(url: str) -> str:
    parts = urlsplit(url)
    if parts.scheme not in ("http", "https") or not parts.hostname:
        raise BadUrl(url)
    return parts.hostname


def safe_fetch(url: str, get=requests.get, resolve=socket.getaddrinfo) -> bytes:
    for _ in range(MAX_REDIRECTS + 1):
        check_host(_split(url), resolve)
        response = get(url, timeout=30, headers=HEADERS, allow_redirects=False, stream=True)
        try:
            location = response.headers.get("Location")
            if response.status_code in (301, 302, 303, 307, 308) and location:
                url = urljoin(url, location)
                continue
            response.raise_for_status()
            body = bytearray()
            for chunk in response.iter_content(64 * 1024):
                body.extend(chunk)
                if len(body) > MAX_BYTES:
                    raise TooLarge(url)
            return bytes(body)
        finally:
            response.close()
    raise ValueError(f"Trop de redirections : {url}")


def probe_feed(url: str, get=requests.get, resolve=socket.getaddrinfo) -> str:
    """valid, not-a-feed, unreachable or blocked: what the settings screen tells the user."""
    from veille.collect import parse_feed, parse_kev  # collect imports this module

    try:
        body = safe_fetch(url, get=get, resolve=resolve)
    except (BadUrl, BlockedAddress):
        return "blocked"
    except Exception:
        return "unreachable"
    source = {"name": "essai", "category": "essai", "kind": "news"}
    try:
        if parse_feed(body, source):
            return "valid"
    except Exception:
        pass
    try:
        if parse_kev(body, source):
            return "valid"
    except Exception:
        pass
    return "not-a-feed"
