"""Pydantic request models and shared value checks."""

from __future__ import annotations

import re
from datetime import UTC, datetime
from decimal import Decimal, InvalidOperation
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, ValidationError, field_validator

PLATE_RE = re.compile(r"^[A-Z0-9-]{2,10}$")
Fuel = Literal["diesel", "petrol", "electric"]


class ApiError(Exception):
    def __init__(self, status: int, message: str) -> None:
        super().__init__(message)
        self.status = status
        self.message = message


def bad(message: str) -> ApiError:
    return ApiError(400, message)


def conflict(message: str) -> ApiError:
    return ApiError(409, message)


def not_found(message: str) -> ApiError:
    return ApiError(404, message)


def parse_time(value: str, *, assume_utc: bool = False) -> datetime:
    text = value.strip()
    try:
        dt = datetime.fromisoformat(text)
    except ValueError:
        raise ValueError(f"'{value}' is not a date and time") from None
    if dt.tzinfo is None:
        if not assume_utc:
            raise ValueError("readAt must have a time zone, like 2026-03-02T07:45:00Z")
        dt = dt.replace(tzinfo=UTC)
    return dt.astimezone(UTC)


def time_key(dt: datetime) -> str:
    return dt.astimezone(UTC).strftime("%Y-%m-%dT%H:%M:%S.%fZ")


def time_out(key: str) -> str:
    base, frac = key[:-1].split(".")
    frac = frac.rstrip("0")
    return f"{base}.{frac}Z" if frac else f"{base}Z"


def to_cents(value: float) -> int:
    try:
        d = Decimal(str(value))
    except InvalidOperation:
        raise ValueError("cost must be a number") from None
    cents = d * 100
    if cents != cents.to_integral_value():
        raise ValueError("cost must be in whole cents")
    return int(cents)


def num(value: float | int | None) -> float | int | None:
    if value is None:
        return None
    if isinstance(value, float) and value.is_integer():
        return int(value)
    return value


def check_text(name: str, value: str, lo: int, hi: int) -> str:
    if not value.strip():
        raise ValueError(f"{name} must not be blank")
    if not lo <= len(value) <= hi:
        raise ValueError(f"{name} must be {lo} to {hi} characters")
    return value


class Body(BaseModel):
    model_config = ConfigDict(strict=True, extra="ignore")


class VanIn(Body):
    plate: str
    make: str
    fuel: Fuel
    tankLitres: float | None = None

    @field_validator("plate")
    @classmethod
    def _plate(cls, v: str) -> str:
        if not PLATE_RE.match(v):
            raise ValueError(
                "plate must be 2 to 10 capital letters, digits or dashes, like AB-123-CD"
            )
        return v

    @field_validator("make")
    @classmethod
    def _make(cls, v: str) -> str:
        return check_text("make", v, 1, 60)

    @field_validator("tankLitres")
    @classmethod
    def _tank(cls, v: float | None) -> float | None:
        if v is not None and not 20 <= v <= 200:
            raise ValueError("tankLitres must be 20 to 200")
        return v


class VanPatch(VanIn):
    plate: str | None = None  # type: ignore[assignment]
    make: str | None = None  # type: ignore[assignment]
    fuel: Fuel | None = None  # type: ignore[assignment]


class ReadingIn(Body):
    vanId: str
    readAt: str
    odometerKm: int
    litres: float | None = None
    cost: float | None = None
    driver: str

    @field_validator("readAt")
    @classmethod
    def _read_at(cls, v: str) -> str:
        dt = parse_time(v)
        if dt > datetime.now(UTC):
            raise ValueError("readAt must not be in the future")
        return time_key(dt)

    @field_validator("odometerKm")
    @classmethod
    def _odo(cls, v: int) -> int:
        if not 0 <= v <= 2_000_000:
            raise ValueError("odometerKm must be 0 to 2000000")
        return v

    @field_validator("litres")
    @classmethod
    def _litres(cls, v: float | None) -> float | None:
        if v is not None and not v > 0:
            raise ValueError("litres must be more than zero")
        return v

    @field_validator("cost")
    @classmethod
    def _cost(cls, v: float | None) -> float | None:
        if v is not None:
            if not 0 <= v <= 1000:
                raise ValueError("cost must be 0 to 1000")
            to_cents(v)
        return v

    @field_validator("driver")
    @classmethod
    def _driver(cls, v: str) -> str:
        return check_text("driver", v, 2, 80)


class ReadingPatch(ReadingIn):
    vanId: str | None = None  # type: ignore[assignment]
    readAt: str | None = None  # type: ignore[assignment]
    odometerKm: int | None = None  # type: ignore[assignment]
    driver: str | None = None  # type: ignore[assignment]


def describe(err: ValidationError) -> str:
    parts = []
    for e in err.errors():
        loc = ".".join(str(p) for p in e["loc"])
        msg = str(e["msg"])
        if msg.startswith("Value error, "):
            msg = msg[len("Value error, ") :]
        parts.append(f"{loc}: {msg}" if loc else msg)
    return "; ".join(parts)


def validate[M: BaseModel](model: type[M], data: Any) -> M:
    if not isinstance(data, dict):
        raise bad("the body must be a JSON object")
    try:
        return model.model_validate(data)
    except ValidationError as e:
        raise bad(describe(e)) from None


def no_nulls(obj: BaseModel, fields: list[str]) -> None:
    for f in fields:
        if f in obj.model_fields_set and getattr(obj, f) is None:
            raise bad(f"{f} must not be null")
