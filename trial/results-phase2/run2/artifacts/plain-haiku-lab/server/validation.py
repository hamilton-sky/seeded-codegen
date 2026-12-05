"""The rules of the sample register, checked on request bodies and query parameters."""

import math
from collections.abc import Mapping
from dataclasses import dataclass
from datetime import datetime
from typing import Any

from server.errors import ApiError
from server.timeutil import parse_zoned

KINDS: tuple[str, ...] = ("blood", "tissue", "water", "soil")
STATUSES: tuple[str, ...] = ("received", "in-analysis", "reported", "disposed")
STEPS: tuple[str, ...] = ("received", "moved", "aliquoted", "analysed", "disposed")
SAMPLE_KEYS: tuple[str, ...] = ("kind", "collectedAt", "location", "temperature", "notes")

MAX_TEMPERATURE_EXCLUSIVE = 8.0
MIN_TEMPERATURE = -90.0


@dataclass(frozen=True)
class SampleFields:
    kind: str
    collected_at: datetime
    location: str
    temperature: float
    notes: str | None


@dataclass(frozen=True)
class HandlingFields:
    sample_id: str
    handled_by: str
    handled_at: datetime
    step: str
    note: str | None


def body_dict(payload: object) -> dict[str, Any]:
    if not isinstance(payload, dict):
        raise ApiError(400, "the body must be a JSON object")
    return payload


def _required_text(data: Mapping[str, Any], key: str, low: int, high: int) -> str:
    value = data.get(key)
    if not isinstance(value, str):
        raise ApiError(400, f"{key} must be text")
    if not low <= len(value) <= high:
        raise ApiError(400, f"{key} must be from {low} to {high} characters")
    return value


def _optional_text(data: Mapping[str, Any], key: str, high: int) -> str | None:
    value = data.get(key)
    if value is None:
        return None
    if not isinstance(value, str) or len(value) > high:
        raise ApiError(400, f"{key} must be text of up to {high} characters")
    return value


def _temperature(value: object) -> float:
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        raise ApiError(400, "temperature must be a number")
    degrees = float(value)
    if not math.isfinite(degrees) or not MIN_TEMPERATURE <= degrees < MAX_TEMPERATURE_EXCLUSIVE:
        raise ApiError(400, "temperature must be from -90 up to, not including, 8 degrees Celsius")
    return degrees


def validate_sample(data: Mapping[str, Any]) -> SampleFields:
    kind = data.get("kind")
    if not isinstance(kind, str) or kind not in KINDS:
        raise ApiError(400, "kind must be one of blood, tissue, water, soil")
    return SampleFields(
        kind=kind,
        collected_at=parse_zoned(data.get("collectedAt"), "collectedAt"),
        location=_required_text(data, "location", 1, 60),
        temperature=_temperature(data.get("temperature")),
        notes=_optional_text(data, "notes", 4000),
    )


def validate_handling(data: Mapping[str, Any]) -> HandlingFields:
    sample_id = data.get("sampleId")
    if not isinstance(sample_id, str) or not sample_id:
        raise ApiError(400, "sampleId is required")
    handled_by = _required_text(data, "handledBy", 2, 80)
    handled_at = parse_zoned(data.get("handledAt"), "handledAt")
    step = data.get("step")
    if not isinstance(step, str) or step not in STEPS:
        raise ApiError(400, "step must be one of received, moved, aliquoted, analysed, disposed")
    return HandlingFields(
        sample_id=sample_id,
        handled_by=handled_by,
        handled_at=handled_at,
        step=step,
        note=_optional_text(data, "note", 500),
    )


def query_text(params: Mapping[str, str], key: str) -> str | None:
    """A query parameter, or None when it is absent or empty."""
    value = params.get(key)
    return value if value else None


def query_int(params: Mapping[str, str], key: str, default: int, low: int, high: int) -> int:
    raw = query_text(params, key)
    if raw is None:
        return default
    try:
        value = int(raw)
    except ValueError:
        raise ApiError(400, f"{key} must be a whole number") from None
    if not low <= value <= high:
        raise ApiError(400, f"{key} must be from {low} to {high}")
    return value


def like_pattern(term: str) -> str:
    """A LIKE pattern that finds `term` anywhere, with its wildcard characters taken literally."""
    escaped = term.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
    return f"%{escaped}%"
