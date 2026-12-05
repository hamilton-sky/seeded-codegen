"""Request and answer shapes. JSON names are camel case; checks that need the database live in service.py."""

import math
from collections.abc import Mapping, Sequence
from datetime import UTC, datetime
from typing import Annotated, Any, ClassVar, Literal

from pydantic import (
    AfterValidator,
    BaseModel,
    BeforeValidator,
    ConfigDict,
    Field,
    StringConstraints,
    model_validator,
)
from pydantic.alias_generators import to_camel

from server.domain import parse_zoned


def _number(value: object) -> object:
    if isinstance(value, bool) or not isinstance(value, int | float):
        raise ValueError("must be a number")
    if isinstance(value, float) and not math.isfinite(value):
        raise ValueError("must be a finite number")
    return value


def _whole(value: object) -> object:
    if isinstance(value, bool) or not isinstance(value, int):
        raise ValueError("must be a whole number")
    return value


def _zoned(value: object) -> datetime:
    if not isinstance(value, str):
        raise ValueError("must be text like 2026-03-02T07:45:00Z")
    parsed = parse_zoned(value)
    if parsed > datetime.now(UTC):
        raise ValueError("cannot be in the future")
    return parsed


def _whole_cents(value: float) -> float:
    cents = value * 100
    if abs(cents - round(cents)) > 1e-6:
        raise ValueError("must be in whole cents, like 61.5 or 61.25")
    return value


Plate = Annotated[str, StringConstraints(strict=True, min_length=2, max_length=10, pattern=r"^[A-Z0-9-]+$")]
Make = Annotated[str, StringConstraints(strict=True, min_length=1, max_length=60)]
Driver = Annotated[str, StringConstraints(strict=True, min_length=2, max_length=80)]
VanId = Annotated[str, StringConstraints(strict=True, min_length=1)]
Fuel = Literal["diesel", "petrol", "electric"]
TankLitres = Annotated[int, BeforeValidator(_whole), Field(ge=20, le=200)]
Odometer = Annotated[int, BeforeValidator(_whole), Field(ge=0, le=2_000_000)]
Litres = Annotated[float, BeforeValidator(_number), Field(gt=0)]
Euros = Annotated[float, BeforeValidator(_number), Field(ge=0, le=1000), AfterValidator(_whole_cents)]
ZonedTime = Annotated[datetime, BeforeValidator(_zoned)]


class CamelModel(BaseModel):
    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True, extra="ignore")

    # Keys that may be left out of a PATCH but may not be sent as null.
    null_forbidden: ClassVar[tuple[str, ...]] = ()

    @model_validator(mode="before")
    @classmethod
    def reject_nulls(cls, data: Any) -> Any:
        if isinstance(data, dict):
            for key in cls.null_forbidden:
                if data.get(key, "given") is None:
                    raise ValueError(f"{key} cannot be null")
        return data


class VanIn(CamelModel):
    plate: Plate
    make: Make
    fuel: Fuel
    tank_litres: TankLitres | None = None


class VanPatch(CamelModel):
    null_forbidden: ClassVar[tuple[str, ...]] = ("plate", "make", "fuel")

    plate: Plate | None = None
    make: Make | None = None
    fuel: Fuel | None = None
    tank_litres: TankLitres | None = None


class ReadingIn(CamelModel):
    van_id: VanId
    read_at: ZonedTime
    odometer_km: Odometer
    litres: Litres | None = None
    cost: Euros | None = None
    driver: Driver


class ReadingPatch(CamelModel):
    null_forbidden: ClassVar[tuple[str, ...]] = ("vanId", "readAt", "odometerKm", "driver")

    van_id: VanId | None = None
    read_at: ZonedTime | None = None
    odometer_km: Odometer | None = None
    litres: Litres | None = None
    cost: Euros | None = None
    driver: Driver | None = None


class VanOut(CamelModel):
    id: str
    plate: str
    make: str
    fuel: str
    tank_litres: int | None
    odometer_km: int | None
    reading_count: int
    litres_total: float
    cost_total: float


class ReadingOut(CamelModel):
    id: str
    van_id: str
    read_at: str
    odometer_km: int
    litres: float | None
    cost: float | None
    driver: str


class ReadingPage(BaseModel):
    items: list[ReadingOut]
    total: int


def validation_message(errors: Sequence[Mapping[str, object]]) -> str:
    """The first problem, as `field: reason`, for the `error` of a 400."""
    if not errors:
        return "the request is not valid"
    first = errors[0]
    loc = first.get("loc")
    parts = [str(part) for part in loc if part not in ("body", "query")] if isinstance(loc, tuple | list) else []
    message = str(first.get("msg", "is not valid")).removeprefix("Value error, ")
    return f"{'.'.join(parts)}: {message}" if parts else message
