"""Search in the 30-day history, accents and case ignored (same rules as the app)."""
import unicodedata


def normalize(text) -> str:
    decomposed = unicodedata.normalize("NFD", str(text or ""))
    return "".join(c for c in decomposed if not unicodedata.combining(c)).lower()


def matches(entry: dict, query: str, category: str) -> bool:
    if category and entry.get("category") != category:
        return False
    haystack = normalize(f"{entry.get('title', '')} {entry.get('summary', '')} {entry.get('source', '')}")
    return all(word in haystack for word in normalize(query).split())


def search(db, query: str, category: str, limit: int = 60) -> dict:
    found = [e for e in db.archive_entries() if matches(e, query, category)]
    return {"total": len(found), "entries": found[:limit]}
