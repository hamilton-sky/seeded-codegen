"""Pydantic request models and helpers to turn rows into JSON."""

from __future__ import annotations

from datetime import UTC, datetime
from typing import Annotated, Any, Literal

from pydantic import (
    AwareDatetime,
    BaseModel,
    ConfigDict,
    Field,
    ValidationError,
    field_validator,
    model_validator,
)

from .db import Reading, Van

PLATE_PATTERN = r"^[A-Z0-9-]{2,10}$"

Fuel = Literal["diesel", "petrol", "electric"]


class VanIn(BaseModel):
    model_config = ConfigDict(extra="ignore")

    plate: Annotated[str, Field(strict=True, pattern=PLATE_PATTERN)]
    make: Annotated[str, Field(strict=True, min_length=1, max_length=60)]
    fuel: Fuel
    tankLitres: Annotated[float | None, Field(strict=True, ge=20, le=200)] = None

    @field_validator("make")
    @classmethod
    def _make_not_blank(cls, v: str) -> str:
        if not v.strip():
            raise ValueError("make must not be blank")
        return v

    @model_validator(mode="after")
    def _tank(self) -> VanIn:
        if self.fuel == "electric" and self.tankLitres is not None:
            raise ValueError("an electric van has no tank")
        if self.fuel != "electric" and self.tankLitres is None:
            raise ValueError("tankLitres is required for a diesel or petrol van")
        return self


class ReadingIn(BaseModel):
    model_config = ConfigDict(extra="ignore")

    vanId: Annotated[str, Field(strict=True, min_length=1)]
    readAt: AwareDatetime
    odometerKm: Annotated[int, Field(strict=True, ge=0, le=2_000_000)]
    litres: Annotated[float | None, Field(strict=True, gt=0)] = None
    cost: Annotated[float | None, Field(strict=True, ge=0, le=1000)] = None
    driver: Annotated[str, Field(strict=True, min_length=2, max_length=80)]

    @field_validator("readAt")
    @classmethod
    def _not_future(cls, v: datetime) -> datetime:
        if v.astimezone(UTC) > datetime.now(UTC):
            raise ValueError("readAt must not be in the future")
        return v

    @field_validator("cost")
    @classmethod
    def _cents(cls, v: float | None) -> float | None:
        if v is not None and abs(round(v * 100) - v * 100) > 1e-6:
            raise ValueError("cost must be in whole cents")
        return v

    @field_validator("driver")
    @classmethod
    def _driver_not_blank(cls, v: str) -> str:
        if len(v.strip()) < 2:
            raise ValueError("driver must be 2 to 80 characters")
        return v

    def utc_read_at(self) -> datetime:
        return self.readAt.astimezone(UTC).replace(tzinfo=None)

    def cost_cents(self) -> int | None:
        return None if self.cost is None else round(self.cost * 100)


def describe(err: ValidationError) -> str:
    first = err.errors()[0]
    loc = ".".join(str(p) for p in first.get("loc", ()) if p != "body")
    msg = str(first.get("msg", "invalid input"))
    if msg.startswith("Value error, "):
        msg = msg[len("Value error, ") :]
    return f"{loc}: {msg}" if loc else msg


def num(v: float | int | None) -> float | int | None:
    if v is None:
        return None
    if isinstance(v, float) and v.is_integer():
        return int(v)
    return v


def fmt_time(dt: datetime) -> str:
    base = dt.strftime("%Y-%m-%dT%H:%M:%S")
    if dt.microsecond:
        base += f".{dt.microsecond // 1000:03d}"
    return base + "Z"


def van_json(van: Van, stats: tuple[int | None, int, float | None, int | None]) -> dict[str, Any]:
    odo, count, litres, cents = stats
    return {
        "id": van.id,
        "plate": van.plate,
        "make": van.make,
        "fuel": van.fuel,
        "tankLitres": num(van.tank_litres),
        "odometerKm": odo,
        "readingCount": count,
        "litresTotal": num(round(litres or 0.0, 6)),
        "costTotal": num((cents or 0) / 100),
    }


def reading_json(r: Reading) -> dict[str, Any]:
    return {
        "id": r.id,
        "vanId": r.van_id,
        "readAt": fmt_time(r.read_at),
        "odometerKm": r.odometer_km,
        "litres": num(r.litres),
        "cost": None if r.cost_cents is None else num(r.cost_cents / 100),
        "driver": r.driver,
    }


def van_input(van: Van) -> dict[str, Any]:
    return {
        "plate": van.plate,
        "make": van.make,
        "fuel": van.fuel,
        "tankLitres": van.tank_litres,
    }


def reading_input(r: Reading) -> dict[str, Any]:
    return {
        "vanId": r.van_id,
        "readAt": r.read_at.replace(tzinfo=UTC),
        "odometerKm": r.odometer_km,
        "litres": r.litres,
        "cost": None if r.cost_cents is None else r.cost_cents / 100,
        "driver": r.driver,
    }
