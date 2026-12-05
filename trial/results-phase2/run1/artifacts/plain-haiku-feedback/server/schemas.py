from __future__ import annotations

import re
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, StrictInt, StrictStr, field_validator
from pydantic.alias_generators import to_camel

AREAS: tuple[str, ...] = ("billing", "delivery", "product", "support", "website")
CHANNELS: tuple[str, ...] = ("email", "app", "phone", "store")
STATUSES: tuple[str, ...] = ("new", "triaged", "closed")
SENTIMENT_RANGES: dict[str, tuple[int, int]] = {
    "detractor": (0, 6),
    "passive": (7, 8),
    "promoter": (9, 10),
}

Area = Literal["billing", "delivery", "product", "support", "website"]
Channel = Literal["email", "app", "phone", "store"]

EMAIL_RE = re.compile(r"[^@\s]+@[^@\s]+\.[^@\s]+")


def normalize_topic_name(value: str) -> str:
    name = value.lower()
    if not 2 <= len(name) <= 40:
        raise ValueError("name must be 2 to 40 characters")
    return name


def _check_score(value: int) -> int:
    if not 0 <= value <= 10:
        raise ValueError("score must be a whole number from 0 to 10")
    return value


def _check_comment(value: str) -> str:
    if not 1 <= len(value) <= 5000:
        raise ValueError("comment must be 1 to 5000 characters")
    return value


def _check_topics(value: list[str]) -> list[str]:
    unique = list(dict.fromkeys(value))
    if len(unique) > 5:
        raise ValueError("a piece of feedback has at most five topics")
    return unique


def _check_email(value: str | None) -> str | None:
    if value is None:
        return None
    if len(value) > 254 or EMAIL_RE.fullmatch(value) is None:
        raise ValueError("customerEmail must be an email address")
    return value


class _Body(BaseModel):
    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True, extra="ignore")


class TopicCreate(_Body):
    name: StrictStr

    @field_validator("name")
    @classmethod
    def _name(cls, value: str) -> str:
        return normalize_topic_name(value)


class TopicPatch(_Body):
    name: StrictStr | None = None

    @field_validator("name")
    @classmethod
    def _name(cls, value: str | None) -> str:
        if value is None:
            raise ValueError("name cannot be null")
        return normalize_topic_name(value)


class FeedbackCreate(_Body):
    score: StrictInt
    comment: StrictStr
    channel: Channel
    areas: list[Area] = Field(default_factory=list)
    topic_ids: list[StrictStr] = Field(default_factory=list)
    customer_email: StrictStr | None = None
    received_at: StrictStr | None = None

    @field_validator("score")
    @classmethod
    def _score(cls, value: int) -> int:
        return _check_score(value)

    @field_validator("comment")
    @classmethod
    def _comment(cls, value: str) -> str:
        return _check_comment(value)

    @field_validator("areas")
    @classmethod
    def _areas(cls, value: list[str]) -> list[str]:
        return list(dict.fromkeys(value))

    @field_validator("topic_ids")
    @classmethod
    def _topics(cls, value: list[str]) -> list[str]:
        return _check_topics(value)

    @field_validator("customer_email")
    @classmethod
    def _email(cls, value: str | None) -> str | None:
        return _check_email(value)


class FeedbackPatch(_Body):
    score: StrictInt | None = None
    comment: StrictStr | None = None
    channel: Channel | None = None
    areas: list[Area] | None = None
    topic_ids: list[StrictStr] | None = None
    customer_email: StrictStr | None = None
    received_at: StrictStr | None = None

    @field_validator("score")
    @classmethod
    def _score(cls, value: int | None) -> int:
        if value is None:
            raise ValueError("score cannot be null")
        return _check_score(value)

    @field_validator("comment")
    @classmethod
    def _comment(cls, value: str | None) -> str:
        if value is None:
            raise ValueError("comment cannot be null")
        return _check_comment(value)

    @field_validator("channel", "received_at")
    @classmethod
    def _not_null(cls, value: str | None) -> str:
        if value is None:
            raise ValueError("this field cannot be null")
        return value

    @field_validator("areas")
    @classmethod
    def _areas(cls, value: list[str] | None) -> list[str]:
        if value is None:
            raise ValueError("areas cannot be null")
        return list(dict.fromkeys(value))

    @field_validator("topic_ids")
    @classmethod
    def _topics(cls, value: list[str] | None) -> list[str]:
        if value is None:
            raise ValueError("topicIds cannot be null")
        return _check_topics(value)

    @field_validator("customer_email")
    @classmethod
    def _email(cls, value: str | None) -> str | None:
        return _check_email(value)
