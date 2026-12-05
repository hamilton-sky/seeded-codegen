"""The /readings resource, including the CSV import."""

from typing import Annotated, Any

from fastapi import APIRouter, Query, Request, Response
from sqlalchemy import func, select
from sqlalchemy.sql.elements import ColumnElement

from server.common import checked, new_id, parse_instant, store_time
from server.csv_import import import_csv
from server.deps import DB
from server.service import (
    ReadingIn,
    apply_values,
    check_reading,
    find_reading,
    new_reading_row,
    reading_out,
)
from server.errors import ApiError
from server.tables import ReadingRow

router = APIRouter(prefix="/readings")


@router.get("")
def list_readings(
    session: DB,
    vanId: str | None = None,
    driver: str | None = None,
    read_at_gte: Annotated[str | None, Query(alias="readAt.gte")] = None,
    read_at_lt: Annotated[str | None, Query(alias="readAt.lt")] = None,
    odometer_gte: Annotated[int | None, Query(alias="odometerKm.gte")] = None,
    odometer_lte: Annotated[int | None, Query(alias="odometerKm.lte")] = None,
    limit: Annotated[int, Query(ge=1, le=1000)] = 50,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> dict[str, Any]:
    filters: list[ColumnElement[bool]] = []
    if vanId:
        filters.append(ReadingRow.van_id == vanId)
    if driver:
        filters.append(ReadingRow.driver == driver)
    if read_at_gte:
        filters.append(ReadingRow.read_at >= store_time(parse_instant(read_at_gte, "readAt.gte")))
    if read_at_lt:
        filters.append(ReadingRow.read_at < store_time(parse_instant(read_at_lt, "readAt.lt")))
    if odometer_gte is not None:
        filters.append(ReadingRow.odometer_km >= odometer_gte)
    if odometer_lte is not None:
        filters.append(ReadingRow.odometer_km <= odometer_lte)

    total = session.scalar(select(func.count(ReadingRow.id)).where(*filters)) or 0
    rows = session.scalars(
        select(ReadingRow)
        .where(*filters)
        .order_by(ReadingRow.read_at, ReadingRow.id)
        .limit(limit)
        .offset(offset)
    )
    return {"items": [reading_out(row) for row in rows], "total": total}


@router.post("", status_code=201)
def create_reading(body: dict[str, Any], session: DB) -> dict[str, Any]:
    data = checked(ReadingIn, body)
    values = check_reading(session, data, None)
    row = new_reading_row(new_id(), values)
    session.add(row)
    session.flush()
    return reading_out(row)


@router.post("/import", status_code=201)
async def import_readings(request: Request, session: DB) -> dict[str, int]:
    raw = await request.body()
    try:
        text = raw.decode("utf-8-sig")
    except UnicodeDecodeError:
        raise ApiError(400, "line 1: the file must be UTF-8 text") from None
    return {"imported": import_csv(session, text)}


@router.get("/{reading_id}")
def get_reading(reading_id: str, session: DB) -> dict[str, Any]:
    return reading_out(find_reading(session, reading_id))


@router.patch("/{reading_id}")
def update_reading(reading_id: str, body: dict[str, Any], session: DB) -> dict[str, Any]:
    row = find_reading(session, reading_id)
    data = checked(ReadingIn, {**reading_out(row), **body})
    values = check_reading(session, data, reading_id)
    apply_values(row, values)
    session.flush()
    return reading_out(row)


@router.delete("/{reading_id}", status_code=204)
def delete_reading(reading_id: str, session: DB) -> Response:
    row = find_reading(session, reading_id)
    session.delete(row)
    session.flush()
    return Response(status_code=204)
