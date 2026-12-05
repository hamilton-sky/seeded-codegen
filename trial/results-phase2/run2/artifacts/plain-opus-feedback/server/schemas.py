import re
from datetime import UTC, datetime, timedelta
from typing import Literal, Self

from pydantic import BaseModel, ConfigDict, Field, StrictInt, StrictStr, field_validator, model_validator
from pydantic.alias_generators import to_camel

Channel = Literal["email", "app", "phone", "store"]
Area = Literal["billing", "delivery", "product", "support", "website"]
AREAS: tuple[str, ...] = ("billing", "delivery", "product", "support", "website")
CHANNELS: tuple[str, ...] = ("email", "app", "phone", "store")
STATUSES: tuple[str, ...] = ("new", "triaged", "closed")
SENTIMENTS: tuple[str, ...] = ("detractor", "passive", "promoter")
MAX_TOPICS = 5
EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
FUTURE_SLACK = timedelta(seconds=5)


def sentiment_of(score: int) -> str:
    if score <= 6:
        return "detractor"
    if score <= 8:
        return "passive"
    return "promoter"


def parse_aware(value: str) -> datetime:
    """Parse an ISO 8601 date-time that carries a zone, answering it in UTC."""
    text = value.strip()
    if "T" not in text and " " not in text:
        raise ValueError("must be a date and time with a time zone")
    try:
        parsed = datetime.fromisoformat(text)
    except ValueError:
        raise ValueError("must be an ISO 8601 date and time with a time zone") from None
    if parsed.tzinfo is None or parsed.utcoffset() is None:
        raise ValueError("must include a time zone")
    return parsed.astimezone(UTC)


def format_utc(value: datetime) -> str:
    aware = value.replace(tzinfo=UTC) if value.tzinfo is None else value.astimezone(UTC)
    text = aware.isoformat(timespec="milliseconds" if aware.microsecond else "seconds")
    return text.replace("+00:00", "Z")


def normalize_topic_name(value: str) -> str:
    name = " ".join(value.split()).lower()
    if len(name) < 2 or len(name) > 40:
        raise ValueError("must be 2 to 40 characters")
    return name


class ApiModel(BaseModel):
    model_config = ConfigDict(extra="ignore", alias_generator=to_camel, populate_by_name=True)


class TopicCreate(ApiModel):
    name: StrictStr

    @field_validator("name")
    @classmethod
    def _name(cls, v: str) -> str:
        return normalize_topic_name(v)


class TopicPatch(ApiModel):
    name: StrictStr | None = None

    @field_validator("name")
    @classmethod
    def _name(cls, v: str | None) -> str | None:
        if v is None:
            raise ValueError("must not be null")
        return normalize_topic_name(v)


def _comment(v: str) -> str:
    if not v.strip():
        raise ValueError("must not be blank")
    if len(v) > 5000:
        raise ValueError("must be at most 5000 characters")
    return v


def _email(v: str | None) -> str | None:
    if v is None:
        return None
    text = v.strip()
    if text == "":
        return None
    if len(text) > 254 or not EMAIL_RE.match(text):
        raise ValueError("must be an email address")
    return text


def _received(v: str | None) -> datetime | None:
    if v is None:
        return None
    parsed = parse_aware(v)
    if parsed > datetime.now(UTC) + FUTURE_SLACK:
        raise ValueError("must not be in the future")
    return parsed


def _unique_areas(v: list[str]) -> list[str]:
    return list(dict.fromkeys(v))


def _unique_topics(v: list[str]) -> list[str]:
    out = list(dict.fromkeys(v))
    if len(out) > MAX_TOPICS:
        raise ValueError(f"at most {MAX_TOPICS} topics")
    return out


class FeedbackCreate(ApiModel):
    score: StrictInt = Field(ge=0, le=10)
    comment: StrictStr = Field(min_length=1)
    channel: Channel
    areas: list[Area] = Field(default_factory=list)
    topic_ids: list[StrictStr] = Field(default_factory=list)
    customer_email: StrictStr | None = None
    received_at: StrictStr | None = None

    @field_validator("comment")
    @classmethod
    def _c(cls, v: str) -> str:
        return _comment(v)

    @field_validator("areas")
    @classmethod
    def _a(cls, v: list[str]) -> list[str]:
        return _unique_areas(v)

    @field_validator("topic_ids")
    @classmethod
    def _t(cls, v: list[str]) -> list[str]:
        return _unique_topics(v)

    @field_validator("customer_email")
    @classmethod
    def _e(cls, v: str | None) -> str | None:
        return _email(v)

    @field_validator("received_at")
    @classmethod
    def _r(cls, v: str | None) -> str | None:
        parsed = _received(v)
        return None if parsed is None else parsed.isoformat()

    def received(self) -> datetime:
        if self.received_at is None:
            return datetime.now(UTC)
        return datetime.fromisoformat(self.received_at)


class FeedbackPatch(ApiModel):
    score: StrictInt | None = Field(default=None, ge=0, le=10)
    comment: StrictStr | None = Field(default=None, min_length=1)
    channel: Channel | None = None
    areas: list[Area] | None = None
    topic_ids: list[StrictStr] | None = None
    customer_email: StrictStr | None = None
    received_at: StrictStr | None = None

    @field_validator("comment")
    @classmethod
    def _c(cls, v: str | None) -> str | None:
        return None if v is None else _comment(v)

    @field_validator("areas")
    @classmethod
    def _a(cls, v: list[str] | None) -> list[str] | None:
        return None if v is None else _unique_areas(v)

    @field_validator("topic_ids")
    @classmethod
    def _t(cls, v: list[str] | None) -> list[str] | None:
        return None if v is None else _unique_topics(v)

    @field_validator("customer_email")
    @classmethod
    def _e(cls, v: str | None) -> str | None:
        return _email(v)

    @field_validator("received_at")
    @classmethod
    def _r(cls, v: str | None) -> str | None:
        parsed = _received(v)
        return None if parsed is None else parsed.isoformat()

    @model_validator(mode="after")
    def _no_nulls(self) -> Self:
        for name in ("score", "comment", "channel", "areas", "topic_ids", "received_at"):
            if name in self.model_fields_set and getattr(self, name) is None:
                raise ValueError(f"{to_camel(name)}: must not be null")
        return self
