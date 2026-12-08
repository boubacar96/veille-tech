from dataclasses import dataclass
from datetime import datetime


@dataclass
class Item:
    title: str
    link: str
    summary: str
    published: datetime | None
    source: str
    category: str
    kind: str
