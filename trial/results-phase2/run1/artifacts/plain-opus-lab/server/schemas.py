"""Pydantic models for request bodies. JSON names are camel case."""

from datetime import datetime
from typing import Annotated, Literal

from pydantic import BaseModel, BeforeValidator, ConfigDict, Field, field_validator
from pydantic.alias_generators import to_camel

from server.common import now_utc, parse_aware

Kind = Literal["blood", "tissue", "water", "soil"]
Step = Literal["received", "moved", "aliquoted", "analysed", "disposed"]
KINDS: tuple[str, ...] = ("blood", "tissue", "water", "soil")
STATUSES: tuple[str, ...] = ("received", "in-analysis", "reported", "disposed")
STEPS: tuple[str, ...] = ("received", "moved", "aliquoted", "analysed", "disposed")


def _past_time(field: str) -> BeforeValidator:
    def check(value: object) -> datetime:
        parsed = parse_aware(value, field)
        if parsed > now_utc():
            raise ValueError(f"{field} must not be in the future")
        return parsed

    return BeforeValidator(check)


CollectedAt = Annotated[datetime, _past_time("collectedAt")]
HandledAt = Annotated[datetime, _past_time("handledAt")]
Temperature = Annotated[float, Field(strict=True, ge=-90, lt=8)]
Location = Annotated[str, Field(strict=True, min_length=1, max_length=60)]
Notes = Annotated[str, Field(strict=True, max_length=4000)]


class Body(BaseModel):
    model_config = ConfigDict(
        alias_generator=to_camel, populate_by_name=True, extra="ignore", strict=True
    )


class SampleCreate(Body):
    kind: Kind
    collected_at: CollectedAt
    location: Location
    temperature: Temperature
    notes: Notes | None = None

    @field_validator("location")
    @classmethod
    def location_not_blank(cls, value: str) -> str:
        if not value.strip():
            raise ValueError("location must not be blank")
        return value


class SamplePatch(Body):
    kind: Kind | None = None
    collected_at: CollectedAt | None = None
    location: Location | None = None
    temperature: Temperature | None = None
    notes: Notes | None = None

    @field_validator("location")
    @classmethod
    def location_not_blank(cls, value: str | None) -> str | None:
        if value is not None and not value.strip():
            raise ValueError("location must not be blank")
        return value


class HandlingCreate(Body):
    sample_id: Annotated[str, Field(strict=True, min_length=1)]
    handled_by: Annotated[str, Field(strict=True, min_length=2, max_length=80)]
    handled_at: HandledAt
    step: Step
    note: Annotated[str, Field(strict=True, max_length=500)] | None = None

    @field_validator("handled_by")
    @classmethod
    def handled_by_not_blank(cls, value: str) -> str:
        if len(value.strip()) < 2:
            raise ValueError("handledBy must be 2 to 80 characters")
        return value
