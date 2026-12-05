from datetime import datetime
from typing import Annotated

from fastapi import APIRouter, Query, Request, Response

from server.deps import SessionDep
from server.domain import bad_request, parse_zoned, to_naive_utc
from server.schemas import ReadingIn, ReadingOut, ReadingPage, ReadingPatch
from server.service import (
    ReadingFilter,
    create_reading,
    delete_reading,
    get_reading,
    import_readings,
    list_readings,
    reading_out,
    update_reading,
)

router = APIRouter()


def _int_param(name: str, value: str | None, default: int, low: int, high: int) -> int:
    if value is None:
        return default
    try:
        number = int(value)
    except ValueError as err:
        raise bad_request(f"{name} must be a whole number") from err
    if not low <= number <= high:
        raise bad_request(f"{name} must be from {low} to {high}")
    return number


def _time_param(name: str, value: str | None) -> datetime | None:
    if value is None or value == "":
        return None
    try:
        return to_naive_utc(parse_zoned(value))
    except ValueError as err:
        raise bad_request(f"{name}: {err}") from err


def _int_filter(name: str, value: str | None) -> int | None:
    if value is None or value == "":
        return None
    return _int_param(name, value, 0, -(10**12), 10**12)


@router.get("", response_model=ReadingPage)
def list_readings_route(
    session: SessionDep,
    van_id: Annotated[str | None, Query(alias="vanId")] = None,
    driver: str | None = None,
    read_at_gte: Annotated[str | None, Query(alias="readAt.gte")] = None,
    read_at_lt: Annotated[str | None, Query(alias="readAt.lt")] = None,
    odometer_gte: Annotated[str | None, Query(alias="odometerKm.gte")] = None,
    odometer_lte: Annotated[str | None, Query(alias="odometerKm.lte")] = None,
    limit: str | None = None,
    offset: str | None = None,
) -> ReadingPage:
    flt = ReadingFilter(
        van_id=van_id or None,
        driver=driver or None,
        read_from=_time_param("readAt.gte", read_at_gte),
        read_before=_time_param("readAt.lt", read_at_lt),
        odometer_min=_int_filter("odometerKm.gte", odometer_gte),
        odometer_max=_int_filter("odometerKm.lte", odometer_lte),
        limit=_int_param("limit", limit, 50, 1, 500),
        offset=_int_param("offset", offset, 0, 0, 10**9),
    )
    rows, total = list_readings(session, flt)
    return ReadingPage(items=[reading_out(row) for row in rows], total=total)


@router.post("", status_code=201, response_model=ReadingOut)
def create_reading_route(body: ReadingIn, session: SessionDep) -> ReadingOut:
    return reading_out(create_reading(session, body))


@router.post("/import", status_code=201)
async def import_readings_route(request: Request, session: SessionDep) -> dict[str, int]:
    raw = await request.body()
    try:
        text = raw.decode("utf-8-sig")
    except UnicodeDecodeError as err:
        raise bad_request("line 1: the file must be UTF-8 text") from err
    return {"imported": import_readings(session, text)}


@router.get("/{reading_id}", response_model=ReadingOut)
def get_reading_route(reading_id: str, session: SessionDep) -> ReadingOut:
    return reading_out(get_reading(session, reading_id))


@router.patch("/{reading_id}", response_model=ReadingOut)
def update_reading_route(reading_id: str, body: ReadingPatch, session: SessionDep) -> ReadingOut:
    return reading_out(update_reading(session, reading_id, body))


@router.delete("/{reading_id}", status_code=204, response_class=Response)
def delete_reading_route(reading_id: str, session: SessionDep) -> Response:
    delete_reading(session, reading_id)
    return Response(status_code=204)
