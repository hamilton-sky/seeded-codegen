"""Pydantic request bodies."""

from __future__ import annotations

from datetime import datetime
from typing import Annotated, Literal

from pydantic import AfterValidator, AwareDatetime, BaseModel, ConfigDict, Field, field_validator
from pydantic.alias_generators import to_camel

from server.common import check_not_future

Kind = Literal["blood", "tissue", "water", "soil"]
Step = Literal["received", "moved", "aliquoted", "analysed", "disposed"]

MIN_TEMP = -90.0
MAX_TEMP = 8.0


class Body(BaseModel):
    model_config = ConfigDict(
        extra="ignore", alias_generator=to_camel, populate_by_name=True, str_strip_whitespace=False
    )


def _location(value: str | None) -> str | None:
    if value is None:
        return None
    value = value.strip()
    if not 1 <= len(value) <= 60:
        raise ValueError("location must be 1 to 60 characters")
    return value


def _temperature(value: float | None) -> float | None:
    if value is None:
        return None
    if value < MIN_TEMP:
        raise ValueError("temperature must not be below -90")
    if value >= MAX_TEMP:
        raise ValueError("temperature must be below 8")
    return value


def _notes(value: str | None) -> str | None:
    if value is None:
        return None
    if len(value) > 4000:
        raise ValueError("notes must be at most 4000 characters")
    return value if value.strip() else None


def _collected(value: datetime | None) -> datetime | None:
    if value is None:
        return None
    return check_not_future(value, "collectedAt")


class SampleCreate(Body):
    kind: Kind
    collected_at: Annotated[AwareDatetime, AfterValidator(_collected)]
    location: Annotated[str, Field(strict=True), AfterValidator(_location)]
    temperature: Annotated[
        float, Field(strict=True, allow_inf_nan=False), AfterValidator(_temperature)
    ]
    notes: Annotated[str | None, Field(strict=True), AfterValidator(_notes)] = None


class SamplePatch(Body):
    kind: Kind | None = None
    collected_at: Annotated[AwareDatetime | None, AfterValidator(_collected)] = None
    location: Annotated[str | None, Field(strict=True), AfterValidator(_location)] = None
    temperature: Annotated[
        float | None, Field(strict=True, allow_inf_nan=False), AfterValidator(_temperature)
    ] = None
    notes: Annotated[str | None, Field(strict=True), AfterValidator(_notes)] = None


class HandlingCreate(Body):
    sample_id: str = Field(strict=True, min_length=1)
    handled_by: str = Field(strict=True)
    handled_at: AwareDatetime
    step: Step
    note: str | None = Field(default=None, strict=True)

    @field_validator("handled_by")
    @classmethod
    def v_handled_by(cls, value: str) -> str:
        value = value.strip()
        if not 2 <= len(value) <= 80:
            raise ValueError("handledBy must be 2 to 80 characters")
        return value

    @field_validator("handled_at")
    @classmethod
    def v_handled_at(cls, value: datetime) -> datetime:
        return check_not_future(value, "handledAt")

    @field_validator("note")
    @classmethod
    def v_note(cls, value: str | None) -> str | None:
        if value is None:
            return None
        if len(value) > 500:
            raise ValueError("note must be at most 500 characters")
        return value if value.strip() else None
