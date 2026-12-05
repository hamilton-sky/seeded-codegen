"""Pydantic models for request bodies, and the JSON shape of each row."""

from __future__ import annotations

from datetime import UTC, datetime
from typing import Annotated, Any, Literal

from pydantic import AfterValidator, AwareDatetime, BaseModel, ConfigDict, Field
from pydantic.alias_generators import to_camel

from server.db import Handling, Sample

Kind = Literal["blood", "tissue", "water", "soil"]
Step = Literal["received", "moved", "aliquoted", "analysed", "disposed"]
STATUSES = ("received", "in-analysis", "reported", "disposed")
KINDS = ("blood", "tissue", "water", "soil")


def _not_future(value: datetime) -> datetime:
    if value > datetime.now(UTC):
        raise ValueError("must not be in the future")
    return value.astimezone(UTC)


def _not_blank(value: str) -> str:
    if not value.strip():
        raise ValueError("must not be blank")
    return value


PastTime = Annotated[AwareDatetime, AfterValidator(_not_future)]
Location = Annotated[str, Field(strict=True, min_length=1, max_length=60), AfterValidator(_not_blank)]
Temperature = Annotated[float, Field(strict=True, ge=-90, lt=8, allow_inf_nan=False)]
Notes = Annotated[str, Field(strict=True, max_length=4000)]
Who = Annotated[str, Field(strict=True, min_length=2, max_length=80), AfterValidator(_not_blank)]
Note = Annotated[str, Field(strict=True, max_length=500)]


class Body(BaseModel):
    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True, extra="ignore")


class SampleCreate(Body):
    kind: Kind
    collected_at: PastTime
    location: Location
    temperature: Temperature
    notes: Notes | None = None


class SamplePatch(Body):
    kind: Kind | None = None
    collected_at: PastTime | None = None
    location: Location | None = None
    temperature: Temperature | None = None
    notes: Notes | None = None


class HandlingCreate(Body):
    sample_id: Annotated[str, Field(strict=True, min_length=1)]
    handled_by: Who
    handled_at: PastTime
    step: Step
    note: Note | None = None


def utc_text(value: datetime | None) -> str | None:
    if value is None:
        return None
    if value.tzinfo is None:
        value = value.replace(tzinfo=UTC)
    return value.astimezone(UTC).isoformat().replace("+00:00", "Z")


def to_naive_utc(value: datetime) -> datetime:
    return value.astimezone(UTC).replace(tzinfo=None)


def number_out(value: float) -> int | float:
    return int(value) if float(value).is_integer() else value


def sample_out(row: Sample) -> dict[str, Any]:
    return {
        "id": row.id,
        "number": row.number,
        "kind": row.kind,
        "collectedAt": utc_text(row.collected_at),
        "location": row.location,
        "temperature": number_out(row.temperature),
        "notes": row.notes,
        "status": row.status,
        "archivedAt": utc_text(row.archived_at),
        "handlingCount": row.handling_count,
    }


def handling_out(row: Handling) -> dict[str, Any]:
    return {
        "id": row.id,
        "sampleId": row.sample_id,
        "handledBy": row.handled_by,
        "handledAt": utc_text(row.handled_at),
        "step": row.step,
        "note": row.note,
    }
