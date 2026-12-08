import json
import re
from calendar import timegm
from datetime import datetime, timezone
from html import unescape
from typing import Callable

import feedparser
import requests

from veille.models import Item


def clean(text: str) -> str:
    text = re.sub(r"<[^>]*>", " ", unescape(text or ""))
    return " ".join(unescape(text).split())


def parse_feed(content: bytes, source: dict) -> list[Item]:
    items = []
    for entry in feedparser.parse(content).entries:
        title, link = clean(entry.get("title", "")), entry.get("link", "").strip()
        if not title or not link.startswith(("http://", "https://")):
            continue
        stamp = entry.get("published_parsed") or entry.get("updated_parsed")
        published = datetime.fromtimestamp(timegm(stamp), timezone.utc) if stamp else None
        items.append(Item(title, link, clean(entry.get("summary", "")), published,
                          source["name"], source["category"], source["kind"]))
    return items


def parse_kev(content: bytes, source: dict) -> list[Item]:
    items = []
    for v in json.loads(content)["vulnerabilities"]:
        cve = v["cveID"]
        if not re.fullmatch(r"CVE-\d{4}-\d+", cve):
            continue
        added = datetime.fromisoformat(v["dateAdded"]).replace(tzinfo=timezone.utc)
        items.append(Item(clean(f"{cve} — {v['vendorProject']} {v['product']}"),
                          f"https://nvd.nist.gov/vuln/detail/{cve}",
                          clean(v.get("shortDescription", "")), added,
                          source["name"], source["category"], source["kind"]))
    return items


def fetch_url(url: str) -> bytes:
    response = requests.get(url, timeout=30, headers={"User-Agent": "veille-tech/1.0"})
    response.raise_for_status()
    return response.content


def collect(sources: list[dict], fetch: Callable[[str], bytes] = fetch_url) -> tuple[list[Item], list[str]]:
    items, failed = [], []
    for source in sources:
        try:
            parse = parse_kev if source["kind"] == "kev" else parse_feed
            found = parse(fetch(source["url"]), source)
        except Exception:
            found = []
        if not found:
            failed.append(source["name"])
        items.extend(found)
    return items, failed
