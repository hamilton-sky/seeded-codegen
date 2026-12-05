import re
from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, StrictInt, StrictStr, field_validator
from pydantic.alias_generators import to_camel

from server.common import utc_now

Area = Literal["billing", "delivery", "product", "support", "website"]
Channel = Literal["email", "app", "phone", "store"]
Status = Literal["new", "triaged", "closed"]
Sentiment = Literal["detractor", "passive", "promoter"]

AREAS: tuple[str, ...] = ("billing", "delivery", "product", "support", "website")
CHANNELS: tuple[str, ...] = ("email", "app", "phone", "store")
STATUSES: tuple[str, ...] = ("new", "triaged", "closed")
SENTIMENTS: tuple[str, ...] = ("detractor", "passive", "promoter")
MAX_TOPICS = 5

EMAIL = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")


class Camel(BaseModel):
    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True, extra="ignore")


class TopicBody(Camel):
    name: StrictStr

    @field_validator("name")
    @classmethod
    def check_name(cls, value: str) -> str:
        name = value.strip().lower()
        if not 2 <= len(name) <= 40:
            raise ValueError("name must be 2 to 40 characters")
        return name


class FeedbackBody(Camel):
    score: StrictInt = Field(ge=0, le=10)
    comment: StrictStr = Field(min_length=1, max_length=5000)
    channel: Channel
    areas: list[Area] = Field(default_factory=list)
    topic_ids: list[StrictStr] = Field(default_factory=list)
    customer_email: StrictStr | None = None
    received_at: datetime | None = None

    @field_validator("areas")
    @classmethod
    def dedupe_areas(cls, value: list[str]) -> list[str]:
        return list(dict.fromkeys(value))

    @field_validator("topic_ids")
    @classmethod
    def dedupe_topics(cls, value: list[str]) -> list[str]:
        ids = list(dict.fromkeys(value))
        if len(ids) > MAX_TOPICS:
            raise ValueError("a piece of feedback has at most five topics")
        return ids

    @field_validator("customer_email")
    @classmethod
    def check_email(cls, value: str | None) -> str | None:
        if value is not None and not EMAIL.match(value):
            raise ValueError("customerEmail is not an email address")
        return value

    @field_validator("received_at")
    @classmethod
    def check_received(cls, value: datetime | None) -> datetime | None:
        if value is None:
            return None
        if value.tzinfo is None:
            raise ValueError("receivedAt needs a time zone, like 2026-11-28T18:20:00Z")
        if value > utc_now():
            raise ValueError("receivedAt cannot be in the future")
        return value
