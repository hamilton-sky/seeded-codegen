"""The fleet rules: odometer order, tank and litres, plates, and the JSON shapes."""

from datetime import UTC, datetime
from typing import NamedTuple

from pydantic import AwareDatetime, TypeAdapter, ValidationError
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from .db import ReadingRow, VanRow, new_id
from .errors import ApiError
from .schemas import ReadingIn

TIME = TypeAdapter(AwareDatetime)


class VanStats(NamedTuple):
    count: int
    litres: float
    cost_cents: int
    odometer: int | None


EMPTY = VanStats(0, 0.0, 0, None)


def utc_naive(value: datetime) -> datetime:
    return value.astimezone(UTC).replace(tzinfo=None)


def iso_z(naive: datetime) -> str:
    text = naive.strftime("%Y-%m-%dT%H:%M:%S")
    if naive.microsecond:
        text += f".{naive.microsecond:06d}"
    return text + "Z"


def parse_time(text: str) -> datetime:
    try:
        return utc_naive(TIME.validate_python(text))
    except ValidationError as error:
        raise ApiError(400, f"{text!r} is not a time with a zone") from error


def parse_int(text: str) -> int:
    try:
        return int(text)
    except ValueError as error:
        raise ApiError(400, f"{text!r} is not a whole number") from error


def find_van(session: Session, van_id: str) -> VanRow:
    van = session.get(VanRow, van_id)
    if van is None:
        raise ApiError(404, f"no van with id {van_id}")
    return van


def find_reading(session: Session, reading_id: str) -> ReadingRow:
    row = session.get(ReadingRow, reading_id)
    if row is None:
        raise ApiError(404, f"no reading with id {reading_id}")
    return row


def van_stats(session: Session) -> dict[str, VanStats]:
    # The odometer only goes up, so the latest reading is the largest odometer.
    rows = session.execute(
        select(
            ReadingRow.van_id,
            func.count(),
            func.sum(ReadingRow.litres),
            func.sum(ReadingRow.cost_cents),
            func.max(ReadingRow.odometer_km),
        ).group_by(ReadingRow.van_id)
    ).all()
    return {
        row[0]: VanStats(int(row[1]), float(row[2] or 0.0), int(row[3] or 0), row[4])
        for row in rows
    }


def van_json(van: VanRow, stats: VanStats) -> dict[str, object]:
    return {
        "id": van.id,
        "plate": van.plate,
        "make": van.make,
        "fuel": van.fuel,
        "tankLitres": van.tank_litres,
        "odometerKm": stats.odometer,
        "readingCount": stats.count,
        "litresTotal": round(stats.litres, 3),
        "costTotal": stats.cost_cents / 100,
    }


def reading_json(row: ReadingRow) -> dict[str, object]:
    return {
        "id": row.id,
        "vanId": row.van_id,
        "readAt": iso_z(row.read_at),
        "odometerKm": row.odometer_km,
        "litres": None if row.litres is None else round(row.litres, 3),
        "cost": None if row.cost_cents is None else row.cost_cents / 100,
        "driver": row.driver,
    }


def ensure_plate_free(session: Session, plate: str, own_id: str | None) -> None:
    stmt = select(VanRow.id).where(VanRow.plate == plate)
    if own_id is not None:
        stmt = stmt.where(VanRow.id != own_id)
    if session.scalar(stmt) is not None:
        raise ApiError(409, f"plate {plate} is already taken")


def check_van_readings(session: Session, van_id: str, fuel: str, tank: float | None) -> None:
    """A van's new fuel and tank must still fit the readings it already has."""
    if fuel == "electric":
        with_litres = session.scalar(
            select(func.count())
            .select_from(ReadingRow)
            .where(ReadingRow.van_id == van_id, ReadingRow.litres.is_not(None))
        )
        if with_litres:
            raise ApiError(409, "an electric van takes no litres, but it has readings with litres")
    if tank is not None:
        most = session.scalar(
            select(func.max(ReadingRow.litres)).where(ReadingRow.van_id == van_id)
        )
        if most is not None and most > tank:
            raise ApiError(409, "a reading has more litres than the new tank holds")


def check_litres(van: VanRow, litres: float | None) -> None:
    if litres is None:
        return
    if van.fuel == "electric":
        raise ApiError(409, "an electric van takes no litres")
    if van.tank_litres is not None and litres > van.tank_litres:
        raise ApiError(409, "more litres than the van's tank holds")


def check_odometer(
    session: Session, van_id: str, when: datetime, odometer: int, exclude_id: str | None
) -> None:
    stmt = select(ReadingRow.read_at, ReadingRow.odometer_km).where(ReadingRow.van_id == van_id)
    if exclude_id is not None:
        stmt = stmt.where(ReadingRow.id != exclude_id)
    for other_at, other_odometer in session.execute(stmt).all():
        earlier_but_higher = other_at < when and other_odometer > odometer
        later_but_lower = other_at > when and other_odometer < odometer
        same_time_other_value = other_at == when and other_odometer != odometer
        if earlier_but_higher or later_but_lower or same_time_other_value:
            raise ApiError(409, "the odometer is out of order with another reading of this van")


def write_reading(session: Session, data: ReadingIn, row: ReadingRow | None) -> ReadingRow:
    """Create a reading (row is None) or change one, after every rule has passed."""
    van = session.get(VanRow, data.vanId)
    if van is None:
        raise ApiError(400, f"unknown van {data.vanId}")
    when = utc_naive(data.readAt)
    check_litres(van, data.litres)
    check_odometer(session, van.id, when, data.odometerKm, None if row is None else row.id)
    if row is None:
        row = ReadingRow(id=new_id())
        session.add(row)
    row.van_id = van.id
    row.read_at = when
    row.odometer_km = data.odometerKm
    row.litres = data.litres
    row.cost_cents = None if data.cost is None else round(data.cost * 100)
    row.driver = data.driver
    session.flush()
    return row
