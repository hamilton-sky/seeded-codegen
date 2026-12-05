"""Pydantic models for request bodies. JSON names are camel case."""

from datetime import UTC, datetime
from typing import Annotated, Literal, Self

from pydantic import (
    BaseModel,
    ConfigDict,
    Field,
    StrictInt,
    StringConstraints,
    field_validator,
    model_validator,
)
from pydantic.alias_generators import to_camel

Channel = Literal["email", "app", "phone", "store"]
Area = Literal["billing", "delivery", "product", "support", "website"]
Status = Literal["new", "triaged", "closed"]
Sentiment = Literal["detractor", "passive", "promoter"]

Score = Annotated[StrictInt, Field(ge=0, le=10)]
Comment = Annotated[str, StringConstraints(min_length=1, max_length=5000)]
Email = Annotated[str, StringConstraints(pattern=r"^[^@\s]+@[^@\s]+\.[^@\s]+$", max_length=254)]

CAMEL = ConfigDict(alias_generator=to_camel, populate_by_name=True, extra="ignore")


class FeedbackWrite(BaseModel):
    """Body of a create (all required fields checked by the route) or a PATCH (only sent fields change)."""

    model_config = CAMEL

    score: Score | None = None
    comment: Comment | None = None
    channel: Channel | None = None
    areas: list[Area] | None = None
    topic_ids: list[str] | None = None
    customer_email: Email | None = None
    received_at: datetime | None = None

    @field_validator("comment")
    @classmethod
    def _comment_has_text(cls, value: str | None) -> str | None:
        if value is not None and not value.strip():
            raise ValueError("comment cannot be blank")
        return value

    @field_validator("areas")
    @classmethod
    def _areas_once(cls, value: list[str] | None) -> list[str] | None:
        return None if value is None else list(dict.fromkeys(value))

    @field_validator("topic_ids")
    @classmethod
    def _topics_once(cls, value: list[str] | None) -> list[str] | None:
        if value is None:
            return None
        unique = list(dict.fromkeys(value))
        if len(unique) > 5:
            raise ValueError("a feedback has at most five topics")
        return unique

    @field_validator("received_at")
    @classmethod
    def _received_at(cls, value: datetime | None) -> datetime | None:
        if value is None:
            return None
        if value.tzinfo is None or value.utcoffset() is None:
            raise ValueError("receivedAt needs a time zone, like 2026-11-28T18:20:00Z")
        if value > datetime.now(UTC):
            raise ValueError("receivedAt cannot be in the future")
        return value.astimezone(UTC).replace(microsecond=0)

    @model_validator(mode="after")
    def _no_nulls(self) -> Self:
        for name in ("score", "comment", "channel", "areas", "topic_ids", "received_at"):
            if name in self.model_fields_set and getattr(self, name) is None:
                raise ValueError(f"{to_camel(name)} cannot be null")
        return self


class TopicWrite(BaseModel):
    model_config = CAMEL

    name: str | None = None

    @field_validator("name")
    @classmethod
    def _name_length(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip().lower()
        if not 2 <= len(cleaned) <= 40:
            raise ValueError("name must be 2 to 40 characters")
        return cleaned

    @model_validator(mode="after")
    def _no_null_name(self) -> Self:
        if "name" in self.model_fields_set and self.name is None:
            raise ValueError("name cannot be null")
        return self
