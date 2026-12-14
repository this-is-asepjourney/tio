from __future__ import annotations

import html
import re
from datetime import UTC, datetime
from email.utils import parsedate_to_datetime
from typing import Any

import feedparser
import httpx
from sqlalchemy import select
from sqlalchemy.orm import Session

from tio.config import RssFeedConfig
from tio.db.models import NewsItem

_TAG_RE = re.compile(r"<[^>]+>")
_INJECTION_PATTERNS = re.compile(
    r"(ignore\s+(all\s+)?previous\s+instructions|system\s+prompt|"
    r"you\s+are\s+now|assistant:|<\|im_start\|>)",
    re.IGNORECASE,
)


def sanitize_untrusted_text(raw: str, max_len: int = 800) -> str:
    """Strips HTML and neutralizes prompt-injection patterns from untrusted external news."""
    text = html.unescape(_TAG_RE.sub(" ", raw or ""))
    text = re.sub(r"\s+", " ", text).strip()
    text = _INJECTION_PATTERNS.sub("[filtered]", text)
    return text[:max_len]


def _parse_published(entry: Any) -> datetime:
    for key in ("published", "updated"):
        val = entry.get(key)
        if val:
            try:
                dt = parsedate_to_datetime(str(val))
                return dt.astimezone(UTC) if dt.tzinfo else dt.replace(tzinfo=UTC)
            except Exception:
                pass
    return datetime.now(UTC)


def ingest_rss_feeds(
    db: Session,
    feeds: list[RssFeedConfig],
    *,
    timeout_seconds: float = 12.0,
    max_per_feed: int = 15,
) -> list[NewsItem]:
    inserted: list[NewsItem] = []
    with httpx.Client(timeout=timeout_seconds, follow_redirects=True) as client:
        for feed in feeds:
            try:
                resp = client.get(feed.url)
                resp.raise_for_status()
                parsed = feedparser.parse(resp.text)
            except Exception:
                continue

            for entry in parsed.entries[:max_per_feed]:
                url = str(entry.get("link") or "").strip()
                title = sanitize_untrusted_text(str(entry.get("title") or ""), max_len=480)
                if not url or not title:
                    continue

                exists = db.scalar(select(NewsItem).where(NewsItem.url == url))
                if exists is not None:
                    continue

                summary = sanitize_untrusted_text(
                    str(entry.get("summary") or entry.get("description") or ""),
                    max_len=1000,
                )
                item = NewsItem(
                    source=feed.name,
                    title=title,
                    url=url,
                    published_at=_parse_published(entry),
                    raw_summary=summary,
                    fetched_at=datetime.now(UTC),
                )
                db.add(item)
                db.commit()
                db.refresh(item)
                inserted.append(item)
    return inserted
