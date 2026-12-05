"""The rules that need the database: plates, vans with readings, reading checks, paging and CSV import."""

import csv
import io
from dataclasses import dataclass
from datetime import datetime
from uuid import uuid4

from pydantic import ValidationError
from sqlalchemy import func, select
from sqlalchemy.orm import Session
from sqlalchemy.sql.elements import ColumnElement

from server.domain import (
    ApiError,
    bad_request,
    check_fill,
    check_litres,
    check_odometer,
    conflict,
    format_utc,
    not_found,
    to_cents,
    to_naive_utc,
)
from server.schemas import ReadingIn, ReadingOut, ReadingPatch, VanIn, VanOut, VanPatch, validation_message
from server.tables import ReadingRow, VanRow

CSV_COLUMNS: tuple[str, ...] = ("plate", "readAt", "odometerKm", "litres", "cost", "driver")


@dataclass(frozen=True)
class ReadingFilter:
    van_id: str | None = None
    driver: str | None = None
    read_from: datetime | None = None
    read_before: datetime | None = None
    odometer_min: int | None = None
    odometer_max: int | None = None
    limit: int = 50
    offset: int = 0


# ---- answers ---------------------------------------------------------------

def van_out(session: Session, van: VanRow) -> VanOut:
    count, litres, cents = session.execute(
        select(func.count(ReadingRow.id), func.sum(ReadingRow.litres), func.sum(ReadingRow.cost_cents)).where(
            ReadingRow.van_id == van.id
        )
    ).one()
    latest = session.scalar(
        select(ReadingRow.odometer_km)
        .where(ReadingRow.van_id == van.id)
        .order_by(ReadingRow.read_at.desc(), ReadingRow.odometer_km.desc())
        .limit(1)
    )
    return VanOut(
        id=van.id,
        plate=van.plate,
        make=van.make,
        fuel=van.fuel,
        tankLitres=van.tank_litres,
        odometerKm=latest,
        readingCount=int(count),
        litresTotal=round(float(litres or 0.0), 3),
        costTotal=int(cents or 0) / 100,
    )


def reading_out(row: ReadingRow) -> ReadingOut:
    return ReadingOut(
        id=row.id,
        vanId=row.van_id,
        readAt=format_utc(row.read_at),
        odometerKm=row.odometer_km,
        litres=row.litres,
        cost=None if row.cost_cents is None else row.cost_cents / 100,
        driver=row.driver,
    )


# ---- vans -------------------------------------------------------------------

def list_vans(session: Session, fuel: str | None) -> list[VanRow]:
    stmt = select(VanRow).order_by(VanRow.plate)
    if fuel is not None:
        stmt = stmt.where(VanRow.fuel == fuel)
    return list(session.scalars(stmt).all())


def get_van(session: Session, van_id: str) -> VanRow:
    van = session.get(VanRow, van_id)
    if van is None:
        raise not_found(f"no van with id {van_id}")
    return van


def _check_shape(fuel: str, tank: int | None) -> None:
    if fuel == "electric" and tank is not None:
        raise bad_request("an electric van has no tank, so tankLitres must be left out")
    if fuel != "electric" and tank is None:
        raise bad_request("a diesel or petrol van needs tankLitres, the size of its tank in litres")


def _check_plate_free(session: Session, plate: str, own_id: str | None) -> None:
    for other_id in session.scalars(select(VanRow.id).where(VanRow.plate == plate)).all():
        if other_id != own_id:
            raise conflict(f"plate {plate} is already on another van")


def create_van(session: Session, body: VanIn) -> VanRow:
    _check_shape(body.fuel, body.tank_litres)
    _check_plate_free(session, body.plate, None)
    van = VanRow(
        id=str(uuid4()),
        plate=body.plate,
        make=body.make,
        fuel=body.fuel,
        tank_litres=body.tank_litres,
    )
    session.add(van)
    session.commit()
    return van


def update_van(session: Session, van_id: str, patch: VanPatch) -> VanRow:
    van = get_van(session, van_id)
    given = patch.model_fields_set
    plate = patch.plate if patch.plate is not None else van.plate
    make = patch.make if patch.make is not None else van.make
    fuel = patch.fuel if patch.fuel is not None else van.fuel
    tank = patch.tank_litres if "tank_litres" in given else van.tank_litres
    _check_shape(fuel, tank)
    _check_plate_free(session, plate, van.id)
    # Existing readings must still fit the van's new fuel and tank.
    for (litres,) in session.execute(
        select(ReadingRow.litres).where(ReadingRow.van_id == van.id, ReadingRow.litres.is_not(None))
    ).all():
        check_litres(fuel, tank, litres)
    van.plate = plate
    van.make = make
    van.fuel = fuel
    van.tank_litres = tank
    session.commit()
    return van


def delete_van(session: Session, van_id: str) -> None:
    van = get_van(session, van_id)
    count = session.scalar(select(func.count()).select_from(ReadingRow).where(ReadingRow.van_id == van.id))
    if count:
        raise conflict("this van has readings, so it cannot be removed")
    session.delete(van)
    session.commit()


# ---- readings ---------------------------------------------------------------

def get_reading(session: Session, reading_id: str) -> ReadingRow:
    row = session.get(ReadingRow, reading_id)
    if row is None:
        raise not_found(f"no reading with id {reading_id}")
    return row


def _van_for_reading(session: Session, van_id: str) -> VanRow:
    van = session.get(VanRow, van_id)
    if van is None:
        raise bad_request(f"no van with id {van_id}")
    return van


def _van_timeline(session: Session, van_id: str, skip_id: str | None) -> list[tuple[datetime, int]]:
    rows = session.execute(
        select(ReadingRow.id, ReadingRow.read_at, ReadingRow.odometer_km).where(ReadingRow.van_id == van_id)
    ).all()
    return [(read_at, odometer) for row_id, read_at, odometer in rows if row_id != skip_id]


def _apply_rules(
    session: Session,
    van: VanRow,
    read_at: datetime,
    odometer: int,
    litres: float | None,
    cost_cents: int | None,
    skip_id: str | None,
) -> None:
    check_fill(van.fuel, van.tank_litres, litres, cost_cents)
    check_odometer(_van_timeline(session, van.id, skip_id), read_at, odometer)


def create_reading(session: Session, body: ReadingIn) -> ReadingRow:
    van = _van_for_reading(session, body.van_id)
    read_at = to_naive_utc(body.read_at)
    cost = to_cents(body.cost)
    _apply_rules(session, van, read_at, body.odometer_km, body.litres, cost, None)
    row = ReadingRow(
        id=str(uuid4()),
        van_id=van.id,
        read_at=read_at,
        odometer_km=body.odometer_km,
        litres=body.litres,
        cost_cents=cost,
        driver=body.driver,
    )
    session.add(row)
    session.commit()
    return row


def update_reading(session: Session, reading_id: str, patch: ReadingPatch) -> ReadingRow:
    row = get_reading(session, reading_id)
    given = patch.model_fields_set
    van = _van_for_reading(session, patch.van_id if patch.van_id is not None else row.van_id)
    read_at = to_naive_utc(patch.read_at) if patch.read_at is not None else row.read_at
    odometer = patch.odometer_km if patch.odometer_km is not None else row.odometer_km
    litres = patch.litres if "litres" in given else row.litres
    cost = to_cents(patch.cost) if "cost" in given else row.cost_cents
    _apply_rules(session, van, read_at, odometer, litres, cost, row.id)
    row.van_id = van.id
    row.read_at = read_at
    row.odometer_km = odometer
    row.litres = litres
    row.cost_cents = cost
    row.driver = patch.driver if patch.driver is not None else row.driver
    session.commit()
    return row


def delete_reading(session: Session, reading_id: str) -> None:
    row = get_reading(session, reading_id)
    session.delete(row)
    session.commit()


def list_readings(session: Session, flt: ReadingFilter) -> tuple[list[ReadingRow], int]:
    conditions: list[ColumnElement[bool]] = []
    if flt.van_id is not None:
        conditions.append(ReadingRow.van_id == flt.van_id)
    if flt.driver is not None:
        conditions.append(ReadingRow.driver == flt.driver)
    if flt.read_from is not None:
        conditions.append(ReadingRow.read_at >= flt.read_from)
    if flt.read_before is not None:
        conditions.append(ReadingRow.read_at < flt.read_before)
    if flt.odometer_min is not None:
        conditions.append(ReadingRow.odometer_km >= flt.odometer_min)
    if flt.odometer_max is not None:
        conditions.append(ReadingRow.odometer_km <= flt.odometer_max)
    total = session.scalar(select(func.count()).select_from(ReadingRow).where(*conditions)) or 0
    rows = session.scalars(
        select(ReadingRow)
        .where(*conditions)
        .order_by(ReadingRow.read_at, ReadingRow.odometer_km, ReadingRow.id)
        .limit(flt.limit)
        .offset(flt.offset)
    ).all()
    return list(rows), int(total)


def van_readings(session: Session, van_id: str) -> list[ReadingRow]:
    van = get_van(session, van_id)
    stmt = (
        select(ReadingRow)
        .where(ReadingRow.van_id == van.id)
        .order_by(ReadingRow.read_at, ReadingRow.odometer_km, ReadingRow.id)
    )
    return list(session.scalars(stmt).all())


# ---- CSV import -------------------------------------------------------------

def _number_cell(text: str, name: str) -> float | None:
    if text == "":
        return None
    try:
        return float(text)
    except ValueError as err:
        raise bad_request(f"{name} must be a number") from err


def _import_row(
    cells: list[str],
    vans_by_plate: dict[str, VanRow],
    timeline: dict[str, list[tuple[datetime, int]]],
) -> ReadingRow:
    if len(cells) != 6:
        raise bad_request(f"expected 6 columns, found {len(cells)}")
    plate, read_at_text, odometer_text, litres_text, cost_text, driver = [cell.strip() for cell in cells]
    van = vans_by_plate.get(plate)
    if van is None:
        raise bad_request(f"no van has the plate {plate}")
    if not odometer_text.isdigit():
        raise bad_request("odometerKm must be a whole number")
    litres = _number_cell(litres_text, "litres")
    cost = _number_cell(cost_text, "cost")
    try:
        body = ReadingIn.model_validate(
            {
                "vanId": van.id,
                "readAt": read_at_text,
                "odometerKm": int(odometer_text),
                "litres": litres,
                "cost": cost,
                "driver": driver,
            }
        )
    except ValidationError as err:
        raise bad_request(validation_message(err.errors())) from err
    read_at = to_naive_utc(body.read_at)
    cost_cents = to_cents(body.cost)
    check_fill(van.fuel, van.tank_litres, body.litres, cost_cents)
    times = timeline.setdefault(van.id, [])
    check_odometer(times, read_at, body.odometer_km)
    times.append((read_at, body.odometer_km))
    return ReadingRow(
        id=str(uuid4()),
        van_id=van.id,
        read_at=read_at,
        odometer_km=body.odometer_km,
        litres=body.litres,
        cost_cents=cost_cents,
        driver=body.driver,
    )


def import_readings(session: Session, text: str) -> int:
    """Import every row or none. Rows are checked in order, against the stored readings and each other."""
    reader = csv.reader(io.StringIO(text, newline=""))
    try:
        header = next(reader, None)
        if header is None:
            raise bad_request("line 1: the file is empty; the header line is " + ",".join(CSV_COLUMNS))
        if [cell.strip() for cell in header] != list(CSV_COLUMNS):
            raise bad_request("line 1: the header must be " + ",".join(CSV_COLUMNS))

        vans_by_plate = {van.plate: van for van in session.scalars(select(VanRow)).all()}
        timeline: dict[str, list[tuple[datetime, int]]] = {}
        for van_id, read_at, odometer in session.execute(
            select(ReadingRow.van_id, ReadingRow.read_at, ReadingRow.odometer_km)
        ).all():
            timeline.setdefault(van_id, []).append((read_at, odometer))

        pending: list[ReadingRow] = []
        for cells in reader:
            line = reader.line_num
            if not cells:
                continue  # a blank line
            try:
                pending.append(_import_row(cells, vans_by_plate, timeline))
            except ApiError as err:
                raise bad_request(f"line {line}: {err.message}") from err
    except csv.Error as err:
        raise bad_request(f"line {reader.line_num}: the row is not valid CSV") from err

    session.add_all(pending)
    session.commit()
    return len(pending)
