"""Shared settings: categories, sources and notification preferences.

config/settings.json is edited from the phone, so nothing in it is trusted:
anything invalid is dropped or replaced by a default, with a warning in French.
"""
import copy
import json
import re
from pathlib import Path

ALERT_KINDS = ("certfr_alert", "kev")
KINDS = ("news",) + ALERT_KINDS
MAX_CATEGORIES, MAX_SOURCES = 30, 100
CATEGORY_ID = re.compile(r"[a-z0-9-]{1,30}")
UNREADABLE = "Réglages illisibles : valeurs par défaut utilisées."


def _category(cid: str, name: str, emoji: str) -> dict:
    return {"id": cid, "name": name, "emoji": emoji, "followed": True}


def _source(name: str, url: str, category: str, kind: str = "news") -> dict:
    return {"name": name, "url": url, "category": category, "kind": kind}


DEFAULTS: dict = {
    "version": 1,
    "categories": [
        _category("securite", "Sécurité", "🔐"),
        _category("systeme", "Système", "🖥️"),
        _category("ia", "IA", "🤖"),
        _category("dev", "Développement", "💻"),
        _category("maintenance", "Maintenance", "🔧"),
        _category("mobile", "Mobile", "📱"),
    ],
    "sources": [
        _source("CERT-FR alertes", "https://www.cert.ssi.gouv.fr/alerte/feed/", "securite", "certfr_alert"),
        _source("CERT-FR avis", "https://www.cert.ssi.gouv.fr/avis/feed/", "securite"),
        _source("CISA KEV", "https://www.cisa.gov/sites/default/files/feeds/known_exploited_vulnerabilities.json",
                "securite", "kev"),
        _source("BleepingComputer", "https://www.bleepingcomputer.com/feed/", "securite"),
        _source("Microsoft MSRC", "https://api.msrc.microsoft.com/update-guide/rss", "maintenance"),
        _source("Windows IT Pro",
                "https://techcommunity.microsoft.com/t5/s/gxcuf89792/rss/board?board.id=Windows-ITPro-blog", "systeme"),
        _source("IT-Connect", "https://www.it-connect.fr/feed/", "systeme"),
        _source("Hugging Face", "https://huggingface.co/blog/feed.xml", "ia"),
        _source("GitHub Blog", "https://github.blog/feed/", "dev"),
        _source("Numerama", "https://www.numerama.com/feed/", "ia"),
        _source("Frandroid", "https://www.frandroid.com/feed", "mobile"),
        _source("9to5Google", "https://9to5google.com/feed/", "mobile"),
    ],
    "notifications": {"mode": "alerts", "start": 7, "end": 21},
    "profile": {"first_name": ""},
}


def _str(value, limit: int) -> str | None:
    """A non-empty single-line string of at most `limit` characters, else None."""
    if not isinstance(value, str):
        return None
    value = " ".join(value.split())
    return value if 0 < len(value) <= limit else None


def _categories(raw, warnings: list[str]) -> list[dict]:
    out, ids = [], set()
    for row in raw if isinstance(raw, list) else []:
        cid = row.get("id") if isinstance(row, dict) else None
        name = _str(row.get("name"), 40) if isinstance(row, dict) else None
        if not isinstance(cid, str) or not CATEGORY_ID.fullmatch(cid) or cid in ids or not name:
            warnings.append("Une rubrique invalide a été ignorée.")
            continue
        emoji = row.get("emoji")
        emoji = emoji.strip() if isinstance(emoji, str) and len(emoji.strip()) <= 8 else ""
        ids.add(cid)
        out.append({"id": cid, "name": name, "emoji": emoji, "followed": row.get("followed") is not False})
    if len(out) > MAX_CATEGORIES:
        warnings.append(f"Trop de rubriques : seules les {MAX_CATEGORIES} premières sont gardées.")
        out = out[:MAX_CATEGORIES]
    if not out:
        warnings.append("Aucune rubrique valide : rubriques par défaut utilisées.")
        out = copy.deepcopy(DEFAULTS["categories"])
    return out


def _sources(raw, categories: list[dict], warnings: list[str]) -> list[dict]:
    ids = {c["id"] for c in categories}
    out, urls = [], set()
    for row in raw if isinstance(raw, list) else []:
        name = _str(row.get("name"), 60) if isinstance(row, dict) else None
        url = _str(row.get("url"), 500) if isinstance(row, dict) else None
        if not name or not url or not re.match(r"https?://[^\s/]", url, re.I) or url in urls:
            warnings.append(f"Source invalide ignorée : {name or 'sans nom'}.")
            continue
        category = row.get("category")
        if not isinstance(category, str) or category not in ids:
            category = categories[0]["id"]
            warnings.append(f"Source « {name} » : rubrique inconnue, rangée dans « {categories[0]['name']} ».")
        kind = row.get("kind") if isinstance(row.get("kind"), str) and row.get("kind") in KINDS else "news"
        urls.add(url)
        out.append({"name": name, "url": url, "category": category, "kind": kind})
    if len(out) > MAX_SOURCES:
        warnings.append(f"Trop de sources : seules les {MAX_SOURCES} premières sont gardées.")
        out = out[:MAX_SOURCES]
    return out


def _notifications(raw, warnings: list[str]) -> dict:
    default = DEFAULTS["notifications"]
    raw = raw if isinstance(raw, dict) else {}
    mode = raw.get("mode") if raw.get("mode") in ("alerts", "all") else default["mode"]
    start, end = raw.get("start"), raw.get("end")
    valid = all(type(h) is int and 7 <= h <= 21 for h in (start, end)) and start <= end
    if not valid:
        warnings.append("Plage horaire des notifications invalide : 7 h–21 h utilisée.")
        start, end = default["start"], default["end"]
    return {"mode": mode, "start": start, "end": end}


def _profile(raw, warnings: list[str]) -> dict:
    raw = raw if isinstance(raw, dict) else {}
    name = raw.get("first_name", "")
    if name in ("", None):
        return {"first_name": ""}
    clean = _str(name, 40)
    if clean is None:
        warnings.append("Prénom invalide : il a été retiré.")
        return {"first_name": ""}
    return {"first_name": clean}


def validate_settings(raw) -> tuple[dict, list[str]]:
    """Valid settings plus French warnings about everything that was repaired."""
    if not isinstance(raw, dict):
        return copy.deepcopy(DEFAULTS), [UNREADABLE]
    warnings: list[str] = []
    try:
        categories = _categories(raw.get("categories"), warnings)
        return {"version": 1, "categories": categories,
                "sources": _sources(raw.get("sources"), categories, warnings),
                "notifications": _notifications(raw.get("notifications"), warnings),
                "profile": _profile(raw.get("profile"), warnings)}, warnings
    except Exception:  # a shape nobody foresaw must not stop every pass
        return copy.deepcopy(DEFAULTS), [UNREADABLE]


def load_settings(path: Path) -> tuple[dict, list[str]]:
    try:
        raw = json.loads(Path(path).read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return copy.deepcopy(DEFAULTS), [UNREADABLE]
    return validate_settings(raw)


def active_sources(settings: dict) -> list[dict]:
    """Sources of followed categories; CERT-FR and CISA alerts always pass."""
    followed = {c["id"] for c in settings["categories"] if c["followed"]}
    return [s for s in settings["sources"] if s["category"] in followed or s["kind"] in ALERT_KINDS]
