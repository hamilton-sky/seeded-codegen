"""The /vans resource."""

from typing import Any

from fastapi import APIRouter, Response
from sqlalchemy import func, select

from server.common import checked, new_id
from server.deps import DB
from server.errors import ApiError
from server.service import (
    FUELS,
    VanIn,
    find_van,
    has_readings,
    plate_taken,
    reading_out,
    van_base,
    van_out,
)
from server.tables import ReadingRow, VanRow

router = APIRouter(prefix="/vans")


@router.get("")
def list_vans(session: DB, fuel: str | None = None) -> list[dict[str, Any]]:
    stmt = select(VanRow).order_by(VanRow.plate)
    if fuel:
        if fuel not in FUELS:
            raise ApiError(400, "fuel must be diesel, petrol or electric")
        stmt = stmt.where(VanRow.fuel == fuel)
    return [van_out(session, row) for row in session.scalars(stmt)]


@router.post("", status_code=201)
def create_van(body: dict[str, Any], session: DB) -> dict[str, Any]:
    data = checked(VanIn, body)
    if plate_taken(session, data.plate):
        raise ApiError(409, f"the plate {data.plate} is already taken")
    row = VanRow(id=new_id(), plate=data.plate, make=data.make, fuel=data.fuel, tank_litres=data.tankLitres)
    session.add(row)
    session.flush()
    return van_out(session, row)


@router.get("/{van_id}")
def get_van(van_id: str, session: DB) -> dict[str, Any]:
    return van_out(session, find_van(session, van_id))


@router.patch("/{van_id}")
def update_van(van_id: str, body: dict[str, Any], session: DB) -> dict[str, Any]:
    row = find_van(session, van_id)
    data = checked(VanIn, {**van_base(row), **body})
    if plate_taken(session, data.plate, exclude_id=van_id):
        raise ApiError(409, f"the plate {data.plate} is already taken")
    if data.fuel == "electric" and has_readings(session, van_id, litres_only=True):
        raise ApiError(409, "a van with litres in its readings cannot become electric")
    if data.tankLitres is not None:
        biggest = session.scalar(
            select(func.max(ReadingRow.litres_milli)).where(ReadingRow.van_id == van_id)
        )
        if biggest is not None and biggest > data.tankLitres * 1000:
            raise ApiError(409, "a reading holds more litres than the new tank size")
    row.plate = data.plate
    row.make = data.make
    row.fuel = data.fuel
    row.tank_litres = data.tankLitres
    session.flush()
    return van_out(session, row)


@router.delete("/{van_id}", status_code=204)
def delete_van(van_id: str, session: DB) -> Response:
    row = find_van(session, van_id)
    if has_readings(session, van_id):
        raise ApiError(409, "this van has readings and cannot be removed")
    session.delete(row)
    session.flush()
    return Response(status_code=204)


@router.get("/{van_id}/readings")
def van_readings(van_id: str, session: DB) -> list[dict[str, Any]]:
    find_van(session, van_id)
    rows = session.scalars(
        select(ReadingRow).where(ReadingRow.van_id == van_id).order_by(ReadingRow.read_at, ReadingRow.id)
    )
    return [reading_out(row) for row in rows]
