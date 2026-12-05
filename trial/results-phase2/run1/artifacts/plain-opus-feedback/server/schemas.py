"""Pydantic models for every request body. JSON names are camel case."""

import re
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, StrictInt, StrictStr, field_validator

from server.timeutil import received_storage

AREAS: tuple[str, ...] = ("billing", "delivery", "product", "support", "website")
CHANNELS: tuple[str, ...] = ("email", "app", "phone", "store")
STATUSES: tuple[str, ...] = ("new", "triaged", "closed")
SENTIMENTS: tuple[str, ...] = ("detractor", "passive", "promoter")
MAX_AREAS = 5
MAX_TOPICS = 5

EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")

Channel = Literal["email", "app", "phone", "store"]


def sentiment_of(score: int) -> str:
    if score <= 6:
        return "detractor"
    if score <= 8:
        return "passive"
    return "promoter"


def dedupe(values: list[str]) -> list[str]:
    seen: list[str] = []
    for value in values:
        if value not in seen:
            seen.append(value)
    return seen


def check_areas(values: list[str] | None) -> list[str] | None:
    if values is None:
        return None
    for value in values:
        if value not in AREAS:
            raise ValueError(f"unknown area '{value}' (use {', '.join(AREAS)})")
    unique = dedupe(values)
    if len(unique) > MAX_AREAS:
        raise ValueError(f"at most {MAX_AREAS} areas")
    return unique


def check_topic_ids(values: list[str] | None) -> list[str] | None:
    if values is None:
        return None
    unique = dedupe(values)
    if len(unique) > MAX_TOPICS:
        raise ValueError(f"at most {MAX_TOPICS} topics")
    return unique


def check_comment(value: str | None) -> str | None:
    if value is not None and not value.strip():
        raise ValueError("must not be blank")
    return value


def check_email(value: str | None) -> str | None:
    if value is None:
        return None
    text = value.strip()
    if not text:
        return None
    if len(text) > 320 or not EMAIL_RE.match(text):
        raise ValueError("must be an email address")
    return text


def check_received(value: str | None) -> str | None:
    if value is None:
        return None
    return received_storage(value)


def check_topic_name(value: str | None) -> str | None:
    if value is None:
        return None
    name = value.strip().lower()
    if len(name) < 2 or len(name) > 40:
        raise ValueError("must be 2 to 40 characters")
    return name


class FeedbackCreate(BaseModel):
    model_config = ConfigDict(extra="ignore", populate_by_name=True)

    score: StrictInt = Field(ge=0, le=10)
    comment: StrictStr = Field(min_length=1, max_length=5000)
    channel: Channel
    areas: list[StrictStr] = Field(default_factory=list)
    topic_ids: list[StrictStr] = Field(default_factory=list, alias="topicIds")
    customer_email: StrictStr | None = Field(default=None, alias="customerEmail")
    received_at: StrictStr | None = Field(default=None, alias="receivedAt")

    @field_validator("areas")
    @classmethod
    def _areas(cls, value: list[str]) -> list[str]:
        return check_areas(value) or []

    @field_validator("topic_ids")
    @classmethod
    def _topics(cls, value: list[str]) -> list[str]:
        return check_topic_ids(value) or []

    @field_validator("comment")
    @classmethod
    def _comment(cls, value: str) -> str:
        return check_comment(value) or value

    @field_validator("customer_email")
    @classmethod
    def _email(cls, value: str | None) -> str | None:
        return check_email(value)

    @field_validator("received_at")
    @classmethod
    def _received(cls, value: str | None) -> str | None:
        return check_received(value)


class FeedbackPatch(BaseModel):
    model_config = ConfigDict(extra="ignore", populate_by_name=True)

    score: StrictInt | None = Field(default=None, ge=0, le=10)
    comment: StrictStr | None = Field(default=None, min_length=1, max_length=5000)
    channel: Channel | None = None
    areas: list[StrictStr] | None = None
    topic_ids: list[StrictStr] | None = Field(default=None, alias="topicIds")
    customer_email: StrictStr | None = Field(default=None, alias="customerEmail")
    received_at: StrictStr | None = Field(default=None, alias="receivedAt")

    @field_validator("areas")
    @classmethod
    def _areas(cls, value: list[str] | None) -> list[str] | None:
        return check_areas(value)

    @field_validator("topic_ids")
    @classmethod
    def _topics(cls, value: list[str] | None) -> list[str] | None:
        return check_topic_ids(value)

    @field_validator("comment")
    @classmethod
    def _comment(cls, value: str | None) -> str | None:
        return check_comment(value)

    @field_validator("customer_email")
    @classmethod
    def _email(cls, value: str | None) -> str | None:
        return check_email(value)

    @field_validator("received_at")
    @classmethod
    def _received(cls, value: str | None) -> str | None:
        return check_received(value)


class TopicCreate(BaseModel):
    model_config = ConfigDict(extra="ignore")

    name: StrictStr

    @field_validator("name")
    @classmethod
    def _name(cls, value: str) -> str:
        return check_topic_name(value) or value


class TopicPatch(BaseModel):
    model_config = ConfigDict(extra="ignore")

    name: StrictStr | None = None

    @field_validator("name")
    @classmethod
    def _name(cls, value: str | None) -> str | None:
        return check_topic_name(value)
