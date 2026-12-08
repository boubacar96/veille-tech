from datetime import datetime, timedelta

from veille.models import Item

PRODUCTS = ("windows", "microsoft", "office", "exchange", "chrome", "edge", "firefox",
            "fortinet", "cisco", "palo alto", "ivanti", "sonicwall", "citrix", "vpn", "firewall")


LOOKBACK = timedelta(hours=24)
MAX_UNDATED = 10  # per source and per pass


def fresh(items: list[Item], since: datetime | None, now: datetime, seen=frozenset()) -> list[Item]:
    # Look back past the last run so a source down yesterday, or a late item, is not lost;
    # links already shown or considered are skipped.
    since = since - LOOKBACK if since else now - timedelta(hours=36)
    kept, links, titles = [], set(seen), set()
    for it in sorted((i for i in items if i.published), key=lambda i: i.published, reverse=True):
        # KEV is dated to the day only: compare by date.
        newer = it.published.date() >= since.date() if it.kind == "kev" else it.published > since
        key = it.title.casefold()
        if newer and it.link not in links and key not in titles:
            kept.append(it)
            links.add(it.link)
            titles.add(key)
    # A feed without dates would otherwise look healthy and never show anything:
    # its links not seen yet count as new, a few per pass, in the feed's order.
    undated: dict[str, int] = {}
    for it in items:
        key = it.title.casefold()
        if it.published or it.link in links or key in titles or undated.get(it.source, 0) >= MAX_UNDATED:
            continue
        undated[it.source] = undated.get(it.source, 0) + 1
        kept.append(it)
        links.add(it.link)
        titles.add(key)
    return kept


def split_alerts(items: list[Item]) -> tuple[list[Item], list[Item]]:
    alerts, rest = [], []
    for it in items:
        is_alert = it.kind == "certfr_alert" or (
            it.kind == "kev" and any(p in it.title.casefold() for p in PRODUCTS))
        (alerts if is_alert else rest).append(it)
    return alerts, rest
