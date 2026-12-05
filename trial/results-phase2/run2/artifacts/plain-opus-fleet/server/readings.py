from __future__ import annotations

import csv
import io
import uuid
from datetime import UTC, datetime
from typing import Annotated, Any

from fastapi import APIRouter, Depends, Query, Request, Response
from pydantic import ValidationError
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from .db import Reading, Van
from .deps import get_session, json_object
from .errors import ApiError, bad, conflict, not_found
from .models import ReadingIn, describe, reading_input, reading_json
from .rules import reading_problem

router = APIRouter()

SessionDep = Annotated[Session, Depends(get_session)]
CSV_HEADER = ["plate", "readAt", "odometerKm", "litres", "cost", "driver"]


def _get(session: Session, reading_id: str) -> Reading:
    r = session.get(Reading, reading_id)
    if r is None:
        raise not_found(f"reading {reading_id} not found")
    return r


def _validate(data: dict[str, Any]) -> ReadingIn:
    try:
        return ReadingIn.model_validate(data)
    except ValidationError as exc:
        raise bad(describe(exc)) from exc


def _van(session: Session, van_id: str) -> Van:
    van = session.get(Van, van_id)
    if van is None:
        raise bad(f"vanId: van {van_id} does not exist")
    return van


def _time_param(name: str, value: str | None) -> datetime | None:
    if value is None or value == "":
        return None
    try:
        dt = datetime.fromisoformat(value.replace(" ", "+"))
    except ValueError as exc:
        raise bad(f"{name} must be a date-time") from exc
    if dt.tzinfo is not None:
        dt = dt.astimezone(UTC).replace(tzinfo=None)
    return dt


def _int_param(name: str, value: str | None, minimum: int = 0) -> int | None:
    if value is None or value == "":
        return None
    try:
        n = int(value)
    except ValueError as exc:
        raise bad(f"{name} must be a whole number") from exc
    if n < minimum:
        raise bad(f"{name} must be at least {minimum}")
    return n


@router.get("")
async def list_readings(
    session: SessionDep,
    vanId: str | None = None,
    driver: str | None = None,
    read_gte: Annotated[str | None, Query(alias="readAt.gte")] = None,
    read_lt: Annotated[str | None, Query(alias="readAt.lt")] = None,
    odo_gte: Annotated[str | None, Query(alias="odometerKm.gte")] = None,
    odo_lte: Annotated[str | None, Query(alias="odometerKm.lte")] = None,
    limit: str | None = None,
    offset: str | None = None,
) -> dict[str, Any]:
    conds: list[Any] = []
    if vanId:
        conds.append(Reading.van_id == vanId)
    if driver:
        conds.append(Reading.driver == driver)
    gte = _time_param("readAt.gte", read_gte)
    if gte is not None:
        conds.append(Reading.read_at >= gte)
    lt = _time_param("readAt.lt", read_lt)
    if lt is not None:
        conds.append(Reading.read_at < lt)
    og = _int_param("odometerKm.gte", odo_gte)
    if og is not None:
        conds.append(Reading.odometer_km >= og)
    ol = _int_param("odometerKm.lte", odo_lte)
    if ol is not None:
        conds.append(Reading.odometer_km <= ol)
    lim = _int_param("limit", limit, 1)
    off = _int_param("offset", offset, 0)
    lim = 50 if lim is None else min(lim, 1000)
    off = off or 0
    total = session.execute(select(func.count(Reading.id)).where(*conds)).scalar_one()
    rows = session.execute(
        select(Reading)
        .where(*conds)
        .order_by(Reading.read_at, Reading.odometer_km, Reading.id)
        .limit(lim)
        .offset(off)
    ).scalars()
    return {"items": [reading_json(r) for r in rows], "total": int(total)}


@router.post("", status_code=201)
async def create_reading(request: Request, session: SessionDep) -> dict[str, Any]:
    body = _validate(await json_object(request))
    van = _van(session, body.vanId)
    problem = reading_problem(session, van, body.utc_read_at(), body.odometerKm, body.litres)
    if problem:
        raise conflict(problem)
    r = Reading(
        id=str(uuid.uuid4()),
        van_id=van.id,
        read_at=body.utc_read_at(),
        odometer_km=body.odometerKm,
        litres=body.litres,
        cost_cents=body.cost_cents(),
        driver=body.driver,
    )
    session.add(r)
    session.commit()
    return reading_json(r)


def _csv_number(line: int, name: str, text: str, whole: bool) -> int | float | None:
    text = text.strip()
    if text == "":
        return None
    try:
        return int(text) if whole else float(text)
    except ValueError as exc:
        kind = "a whole number" if whole else "a number"
        raise bad(f"line {line}: {name} must be {kind}") from exc


@router.post("/import", status_code=201)
async def import_readings(request: Request, session: SessionDep) -> dict[str, Any]:
    raw = await request.body()
    try:
        text = raw.decode("utf-8-sig")
    except UnicodeDecodeError as exc:
        raise bad("line 1: the file is not UTF-8 text") from exc
    reader = csv.reader(io.StringIO(text))
    header = next(reader, None)
    if header is None or [h.strip() for h in header] != CSV_HEADER:
        raise bad("line 1: the header must be " + ",".join(CSV_HEADER))
    plates = {v.plate: v for v in session.execute(select(Van)).scalars()}
    count = 0
    line = 1
    try:
        for row in reader:
            line = reader.line_num
            if not row or all(c.strip() == "" for c in row):
                continue
            if len(row) != len(CSV_HEADER):
                raise bad(f"line {line}: expected {len(CSV_HEADER)} fields, got {len(row)}")
            plate, read_at, odo, litres, cost, driver = row
            van = plates.get(plate.strip())
            if van is None:
                raise bad(f"line {line}: no van has plate {plate.strip()!r}")
            data: dict[str, Any] = {
                "vanId": van.id,
                "readAt": read_at.strip(),
                "odometerKm": _csv_number(line, "odometerKm", odo, True),
                "litres": _csv_number(line, "litres", litres, False),
                "cost": _csv_number(line, "cost", cost, False),
                "driver": driver,
            }
            try:
                body = ReadingIn.model_validate(data)
            except ValidationError as exc:
                raise bad(f"line {line}: {describe(exc)}") from exc
            problem = reading_problem(
                session, van, body.utc_read_at(), body.odometerKm, body.litres
            )
            if problem:
                raise bad(f"line {line}: {problem}")
            session.add(
                Reading(
                    id=str(uuid.uuid4()),
                    van_id=van.id,
                    read_at=body.utc_read_at(),
                    odometer_km=body.odometerKm,
                    litres=body.litres,
                    cost_cents=body.cost_cents(),
                    driver=body.driver,
                )
            )
            session.flush()
            count += 1
    except ApiError:
        session.rollback()
        raise
    except csv.Error as exc:
        session.rollback()
        raise bad(f"line {reader.line_num}: {exc}") from exc
    session.commit()
    return {"imported": count}


@router.get("/{reading_id}")
async def get_reading(reading_id: str, session: SessionDep) -> dict[str, Any]:
    return reading_json(_get(session, reading_id))


@router.patch("/{reading_id}")
async def update_reading(
    reading_id: str, request: Request, session: SessionDep
) -> dict[str, Any]:
    r = _get(session, reading_id)
    data = await json_object(request)
    body = _validate({**reading_input(r), **data})
    van = _van(session, body.vanId)
    problem = reading_problem(
        session, van, body.utc_read_at(), body.odometerKm, body.litres, exclude_id=r.id
    )
    if problem:
        raise conflict(problem)
    r.van_id = van.id
    r.read_at = body.utc_read_at()
    r.odometer_km = body.odometerKm
    r.litres = body.litres
    r.cost_cents = body.cost_cents()
    r.driver = body.driver
    session.commit()
    return reading_json(r)


@router.delete("/{reading_id}", status_code=204)
async def delete_reading(reading_id: str, session: SessionDep) -> Response:
    r = _get(session, reading_id)
    session.delete(r)
    session.commit()
    return Response(status_code=204)
