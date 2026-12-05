"""Request models, the business rules for vans and readings, and the JSON shapes they answer with."""

from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Annotated, Any, Literal

from pydantic import BaseModel, Field, StrictFloat, StrictInt, field_validator, model_validator
from sqlalchemy import func, select
from sqlalchemy.orm import Session
from sqlalchemy.sql.elements import ColumnElement

from server.common import parse_instant, show_time, store_time, to_units, units_to_number
from server.errors import ApiError
from server.tables import ReadingRow, VanRow

FUELS = ("diesel", "petrol", "electric")


class VanIn(BaseModel):
    plate: str = Field(min_length=2, max_length=10, pattern=r"^[A-Z0-9-]+$")
    make: str = Field(min_length=1, max_length=60)
    fuel: Literal["diesel", "petrol", "electric"]
    tankLitres: Annotated[StrictInt, Field(ge=20, le=200)] | None = None

    @model_validator(mode="after")
    def _tank_matches_fuel(self) -> "VanIn":
        if self.fuel == "electric" and self.tankLitres is not None:
            raise ValueError("an electric van has no tank, so tankLitres must be left out")
        if self.fuel != "electric" and self.tankLitres is None:
            raise ValueError("a diesel or petrol van needs its tank size in tankLitres")
        return self


class ReadingIn(BaseModel):
    vanId: str = Field(min_length=1)
    readAt: str = Field(min_length=1)
    odometerKm: StrictInt = Field(ge=0, le=2000000)
    litres: StrictInt | StrictFloat | None = None
    cost: StrictInt | StrictFloat | None = None
    driver: str = Field(min_length=2, max_length=80)

    @field_validator("litres")
    @classmethod
    def _litres_positive(cls, value: float | None) -> float | None:
        if value is not None and value <= 0:
            raise ValueError("litres must be more than zero")
        return value

    @field_validator("cost")
    @classmethod
    def _cost_range(cls, value: float | None) -> float | None:
        if value is not None and not 0 <= value <= 1000:
            raise ValueError("cost must be from 0 to 1000 euros")
        return value


@dataclass(frozen=True)
class ReadingValues:
    van_id: str
    read_at: str
    odometer_km: int
    litres_milli: int | None
    cost_cents: int | None
    driver: str


def van_base(row: VanRow) -> dict[str, Any]:
    return {"plate": row.plate, "make": row.make, "fuel": row.fuel, "tankLitres": row.tank_litres}


def van_out(session: Session, row: VanRow) -> dict[str, Any]:
    count, litres, cost = session.execute(
        select(func.count(ReadingRow.id), func.sum(ReadingRow.litres_milli), func.sum(ReadingRow.cost_cents))
        .where(ReadingRow.van_id == row.id)
    ).one()
    latest = session.scalar(
        select(ReadingRow.odometer_km)
        .where(ReadingRow.van_id == row.id)
        .order_by(ReadingRow.read_at.desc())
        .limit(1)
    )
    return {
        "id": row.id,
        **van_base(row),
        "odometerKm": latest,
        "readingCount": int(count),
        "litresTotal": units_to_number(litres, 1000),
        "costTotal": units_to_number(cost, 100),
    }


def reading_out(row: ReadingRow) -> dict[str, Any]:
    return {
        "id": row.id,
        "vanId": row.van_id,
        "readAt": show_time(row.read_at),
        "odometerKm": row.odometer_km,
        "litres": None if row.litres_milli is None else units_to_number(row.litres_milli, 1000),
        "cost": None if row.cost_cents is None else units_to_number(row.cost_cents, 100),
        "driver": row.driver,
    }


def find_van(session: Session, van_id: str) -> VanRow:
    row = session.get(VanRow, van_id)
    if row is None:
        raise ApiError(404, f"no van has the id {van_id}")
    return row


def find_reading(session: Session, reading_id: str) -> ReadingRow:
    row = session.get(ReadingRow, reading_id)
    if row is None:
        raise ApiError(404, f"no reading has the id {reading_id}")
    return row


def plate_taken(session: Session, plate: str, exclude_id: str | None = None) -> bool:
    stmt = select(VanRow.id).where(VanRow.plate == plate)
    if exclude_id is not None:
        stmt = stmt.where(VanRow.id != exclude_id)
    return session.scalar(stmt) is not None


def has_readings(session: Session, van_id: str, litres_only: bool = False) -> bool:
    stmt = select(func.count(ReadingRow.id)).where(ReadingRow.van_id == van_id)
    if litres_only:
        stmt = stmt.where(ReadingRow.litres_milli.is_not(None))
    return (session.scalar(stmt) or 0) > 0


def check_order(session: Session, values: ReadingValues, reading_id: str | None) -> None:
    """The odometer only goes up: compare with every other reading of the same van."""

    def clash(*conditions: ColumnElement[bool]) -> bool:
        stmt = select(func.count(ReadingRow.id)).where(ReadingRow.van_id == values.van_id, *conditions)
        if reading_id is not None:
            stmt = stmt.where(ReadingRow.id != reading_id)
        return (session.scalar(stmt) or 0) > 0

    if clash(ReadingRow.read_at < values.read_at, ReadingRow.odometer_km > values.odometer_km):
        raise ApiError(409, "the odometer is lower than an earlier reading of this van")
    if clash(ReadingRow.read_at > values.read_at, ReadingRow.odometer_km < values.odometer_km):
        raise ApiError(409, "the odometer is higher than a later reading of this van")
    if clash(ReadingRow.read_at == values.read_at, ReadingRow.odometer_km != values.odometer_km):
        raise ApiError(409, "another reading of this van at the same time has a different odometer")


def check_reading(session: Session, data: ReadingIn, reading_id: str | None) -> ReadingValues:
    """Apply every rule a reading must pass; return its stored values."""
    van = session.get(VanRow, data.vanId)
    if van is None:
        raise ApiError(400, f"vanId: no van has the id {data.vanId}")
    when = parse_instant(data.readAt)
    if when > datetime.now(UTC):
        raise ApiError(400, "readAt cannot be in the future")
    litres = None if data.litres is None else to_units(data.litres, 1000, "litres")
    cost = None if data.cost is None else to_units(data.cost, 100, "cost")
    if litres is not None:
        if van.fuel == "electric":
            raise ApiError(409, "an electric van takes no fuel, so a reading cannot have litres")
        if van.tank_litres is not None and litres > van.tank_litres * 1000:
            raise ApiError(409, f"litres is more than the van's tank of {van.tank_litres} litres")
    values = ReadingValues(van.id, store_time(when), data.odometerKm, litres, cost, data.driver)
    check_order(session, values, reading_id)
    return values


def new_reading_row(row_id: str, values: ReadingValues) -> ReadingRow:
    return ReadingRow(
        id=row_id,
        van_id=values.van_id,
        read_at=values.read_at,
        odometer_km=values.odometer_km,
        litres_milli=values.litres_milli,
        cost_cents=values.cost_cents,
        driver=values.driver,
    )


def apply_values(row: ReadingRow, values: ReadingValues) -> None:
    row.van_id = values.van_id
    row.read_at = values.read_at
    row.odometer_km = values.odometer_km
    row.litres_milli = values.litres_milli
    row.cost_cents = values.cost_cents
    row.driver = values.driver
