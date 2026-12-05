from __future__ import annotations

import math
from datetime import UTC, datetime
from typing import Annotated, Literal

from pydantic import AfterValidator, BaseModel, ConfigDict, Field, Strict
from pydantic.alias_generators import to_camel

Kind = Literal["blood", "tissue", "water", "soil"]
SampleStatus = Literal["received", "in-analysis", "reported", "disposed"]
Step = Literal["received", "moved", "aliquoted", "analysed", "disposed"]


def _require_zone(value: datetime) -> datetime:
    if value.utcoffset() is None:
        raise ValueError("must include a time zone, such as Z or +01:00")
    return value


def _not_future(value: datetime) -> datetime:
    if value > datetime.now(UTC):
        raise ValueError("must not be in the future")
    return value


def _temperature(value: float) -> float:
    if not math.isfinite(value):
        raise ValueError("must be a number")
    if value >= 8:
        raise ValueError("must be below 8 degrees Celsius")
    if value < -90:
        raise ValueError("must not be below -90 degrees Celsius")
    return value


# A date-time with a zone, not in the future (when it is recorded).
PastDateTime = Annotated[datetime, AfterValidator(_require_zone), AfterValidator(_not_future)]
# A date-time with a zone (filter bounds may be in the future).
ZonedDateTime = Annotated[datetime, AfterValidator(_require_zone)]
Temperature = Annotated[float, Strict(), AfterValidator(_temperature)]
Location = Annotated[str, Field(min_length=1, max_length=60)]


class CamelModel(BaseModel):
    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True, extra="ignore")


class SampleIn(CamelModel):
    kind: Kind
    collected_at: PastDateTime
    location: Location
    temperature: Temperature
    notes: str | None = Field(default=None, max_length=4000)


class SamplePatch(CamelModel):
    kind: Kind | None = None
    collected_at: PastDateTime | None = None
    location: Location | None = None
    temperature: Temperature | None = None
    notes: str | None = Field(default=None, max_length=4000)


class HandlingIn(CamelModel):
    sample_id: str = Field(min_length=1)
    handled_by: str = Field(min_length=2, max_length=80)
    handled_at: PastDateTime
    step: Step
    note: str | None = Field(default=None, max_length=500)
