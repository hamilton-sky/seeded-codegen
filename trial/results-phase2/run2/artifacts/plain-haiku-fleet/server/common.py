"""Shared helpers: ids, times, exact units and body validation."""

import math
import uuid
from datetime import UTC, datetime
from decimal import Decimal
from typing import Any, TypeVar

from pydantic import BaseModel, ValidationError

from server.errors import ApiError, describe_items

M = TypeVar("M", bound=BaseModel)

# Stored times are UTC text in this fixed shape, so they sort and compare as strings.
STORED_TIME = "%Y-%m-%dT%H:%M:%S.%fZ"


def new_id() -> str:
    return str(uuid.uuid4())


def parse_instant(text: str, label: str = "readAt") -> datetime:
    """Parse an ISO date-time that must carry a zone; return it in UTC."""
    try:
        moment = datetime.fromisoformat(text)
    except ValueError:
        raise ApiError(400, f"{label} must be a date-time like 2026-03-02T07:45:00Z") from None
    if moment.utcoffset() is None:
        raise ApiError(400, f"{label} needs a time zone, like 2026-03-02T07:45:00Z")
    return moment.astimezone(UTC)


def store_time(moment: datetime) -> str:
    return moment.astimezone(UTC).strftime(STORED_TIME)


def show_time(stored: str) -> str:
    moment = datetime.strptime(stored, STORED_TIME).replace(tzinfo=UTC)
    return moment.isoformat().replace("+00:00", "Z")


def to_units(value: float, scale: int, label: str) -> int:
    """Exact count of 1/scale units; refuses more decimal places than the scale allows."""
    if not math.isfinite(value):
        raise ApiError(400, f"{label} must be a finite number")
    scaled = Decimal(repr(value)) * scale
    if scaled != scaled.to_integral_value():
        raise ApiError(400, f"{label} has too many decimal places")
    return int(scaled)


def units_to_number(total: int | None, scale: int) -> int | float:
    value = (total or 0) / scale
    return int(value) if value.is_integer() else value


def checked(model: type[M], data: dict[str, Any]) -> M:
    try:
        return model.model_validate(data)
    except ValidationError as exc:
        raise ApiError(400, describe_items(exc.errors())) from None
