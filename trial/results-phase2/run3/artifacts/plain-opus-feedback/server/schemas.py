"""Pydantic request bodies and shared value helpers."""

from __future__ import annotations

import re
from datetime import UTC, datetime, timedelta
from typing import Annotated, Literal

from pydantic import (
    AfterValidator,
    AwareDatetime,
    BaseModel,
    ConfigDict,
    Field,
    StrictInt,
    StrictStr,
    field_validator,
)
from pydantic.alias_generators import to_camel

AREAS: tuple[str, ...] = ("billing", "delivery", "product", "support", "website")
CHANNELS: tuple[str, ...] = ("email", "app", "phone", "store")
STATUSES: tuple[str, ...] = ("new", "triaged", "closed")
SENTIMENTS: tuple[str, ...] = ("detractor", "passive", "promoter")
MAX_TOPICS = 5

Area = Literal["billing", "delivery", "product", "support", "website"]
Channel = Literal["email", "app", "phone", "store"]

EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")


class ApiError(Exception):
    def __init__(self, status: int, message: str) -> None:
        super().__init__(message)
        self.status = status
        self.message = message


def sentiment_of(score: int) -> str:
    if score <= 6:
        return "detractor"
    if score <= 8:
        return "passive"
    return "promoter"


def now_utc() -> datetime:
    return datetime.now(UTC)


def to_store(dt: datetime) -> str:
    """Fixed-width UTC text, so that text order is time order."""
    return dt.astimezone(UTC).strftime("%Y-%m-%dT%H:%M:%S.%fZ")


def from_store(text: str) -> str:
    """Stored UTC text to the API form: seconds, milliseconds when there are any."""
    base, frac = text[:19], text[20:26]
    if frac.strip("0") == "":
        return base + "Z"
    return f"{base}.{frac[:3]}Z"


def _dedupe(values: list[str]) -> list[str]:
    seen: list[str] = []
    for v in values:
        if v not in seen:
            seen.append(v)
    return seen


def _check_comment(v: str) -> str:
    if not v.strip():
        raise ValueError("comment must not be blank")
    return v


def _check_email(v: str | None) -> str | None:
    if v is None:
        return None
    v = v.strip()
    if v == "":
        return None
    if len(v) > 320 or not EMAIL_RE.match(v):
        raise ValueError("customerEmail must be an email address")
    return v


def _check_received(v: datetime | None) -> datetime | None:
    if v is None:
        return None
    if v.astimezone(UTC) > now_utc() + timedelta(seconds=5):
        raise ValueError("receivedAt must not be in the future")
    return v


def _check_areas(v: list[str]) -> list[str]:
    unique = set(v)
    return [a for a in AREAS if a in unique]


def _check_topics(v: list[str]) -> list[str]:
    out = _dedupe(v)
    if len(out) > MAX_TOPICS:
        raise ValueError(f"topicIds may hold at most {MAX_TOPICS} topics")
    return out


class _Body(BaseModel):
    model_config = ConfigDict(extra="ignore", alias_generator=to_camel, populate_by_name=True)


Score = Annotated[StrictInt, Field(ge=0, le=10)]
Comment = Annotated[StrictStr, Field(min_length=1, max_length=5000), AfterValidator(_check_comment)]
Email = Annotated[StrictStr | None, AfterValidator(_check_email)]
Received = Annotated[AwareDatetime | None, AfterValidator(_check_received)]
Areas = Annotated[list[Area], AfterValidator(_check_areas)]
TopicIds = Annotated[list[StrictStr], AfterValidator(_check_topics)]


class FeedbackCreate(_Body):
    score: Score
    comment: Comment
    channel: Channel
    areas: Areas = Field(default_factory=list)
    topic_ids: TopicIds = Field(default_factory=list)
    customer_email: Email = None
    received_at: Received = None


class FeedbackPatch(_Body):
    score: Score | None = None
    comment: Comment | None = None
    channel: Channel | None = None
    areas: Areas | None = None
    topic_ids: TopicIds | None = None
    customer_email: Email = None
    received_at: Received = None


class TopicBody(_Body):
    name: StrictStr

    @field_validator("name")
    @classmethod
    def _name(cls, v: str) -> str:
        v = " ".join(v.split()).lower()
        if not 2 <= len(v) <= 40:
            raise ValueError("name must be 2 to 40 characters")
        return v
