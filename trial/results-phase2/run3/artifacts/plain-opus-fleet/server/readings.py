"""The /readings router, with the CSV import."""

from __future__ import annotations

import csv
import io
from typing import Any

from fastapi import APIRouter, Request, Response
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from .db import Reading, Van
from .logic import fuel_problem, order_problem, reading_json
from .schemas import (
    ApiError,
    ReadingIn,
    ReadingPatch,
    bad,
    conflict,
    no_nulls,
    not_found,
    parse_time,
    time_key,
    to_cents,
    validate,
)
from .session import body_json, session

router = APIRouter()

CSV_HEADER = ["plate", "readAt", "odometerKm", "litres", "cost", "driver"]


def get_reading(s: Session, reading_id: str) -> Reading:
    r = s.get(Reading, reading_id)
    if r is None:
        raise not_found(f"no reading with id {reading_id}")
    return r


def others(s: Session, van_id: str, exclude: str | None) -> list[tuple[str, int]]:
    q = select(Reading.read_at, Reading.odometer_km).where(Reading.van_id == van_id)
    if exclude is not None:
        q = q.where(Reading.id != exclude)
    return [(a, o) for a, o in s.execute(q).all()]


def check_rules(
    s: Session, van: Van, read_at: str, odo: int, litres: float | None, exclude: str | None
) -> None:
    problem = fuel_problem(van, litres) or order_problem(
        others(s, van.id, exclude), read_at, odo
    )
    if problem:
        raise conflict(problem)


def find_van(s: Session, van_id: str) -> Van:
    van = s.get(Van, van_id)
    if van is None:
        raise bad(f"vanId: no van with id {van_id}")
    return van


def int_param(name: str, value: str | None, lo: int, hi: int) -> int | None:
    if value is None or value == "":
        return None
    try:
        n = int(value)
    except ValueError:
        raise bad(f"{name} must be a whole number") from None
    if not lo <= n <= hi:
        raise bad(f"{name} must be {lo} to {hi}")
    return n


def time_param(name: str, value: str | None) -> str | None:
    if value is None or value == "":
        return None
    try:
        return time_key(parse_time(value, assume_utc=True))
    except ValueError as e:
        raise bad(f"{name}: {e}") from None


@router.get("")
async def list_readings(request: Request) -> dict[str, Any]:
    p = request.query_params
    limit = int_param("limit", p.get("limit"), 0, 10_000)
    offset = int_param("offset", p.get("offset"), 0, 10**9) or 0
    odo_min = int_param("odometerKm.gte", p.get("odometerKm.gte"), -(10**12), 10**12)
    odo_max = int_param("odometerKm.lte", p.get("odometerKm.lte"), -(10**12), 10**12)
    at_min = time_param("readAt.gte", p.get("readAt.gte"))
    at_max = time_param("readAt.lt", p.get("readAt.lt"))
    conds: list[Any] = []
    if p.get("vanId"):
        conds.append(Reading.van_id == p["vanId"])
    if p.get("driver"):
        conds.append(Reading.driver == p["driver"])
    if at_min is not None:
        conds.append(Reading.read_at >= at_min)
    if at_max is not None:
        conds.append(Reading.read_at < at_max)
    if odo_min is not None:
        conds.append(Reading.odometer_km >= odo_min)
    if odo_max is not None:
        conds.append(Reading.odometer_km <= odo_max)
    with session(request) as s:
        total = s.scalar(select(func.count(Reading.id)).where(*conds)) or 0
        rows = s.scalars(
            select(Reading)
            .where(*conds)
            .order_by(Reading.read_at, Reading.odometer_km, Reading.id)
            .limit(50 if limit is None else limit)
            .offset(offset)
        ).all()
        return {"items": [reading_json(r) for r in rows], "total": total}


@router.post("", status_code=201)
async def create_reading(request: Request) -> dict[str, Any]:
    data = validate(ReadingIn, await body_json(request))
    with session(request) as s:
        van = find_van(s, data.vanId)
        check_rules(s, van, data.readAt, data.odometerKm, data.litres, None)
        r = Reading(
            van_id=van.id,
            read_at=data.readAt,
            odometer_km=data.odometerKm,
            litres=data.litres,
            cost_cents=None if data.cost is None else to_cents(data.cost),
            driver=data.driver,
        )
        s.add(r)
        s.commit()
        return reading_json(r)


@router.post("/import", status_code=201)
async def import_readings(request: Request) -> dict[str, Any]:
    raw = await request.body()
    try:
        text = raw.decode("utf-8-sig")
    except UnicodeDecodeError:
        raise bad("line 1: the file is not UTF-8 text") from None
    with session(request) as s:
        vans = {v.plate: v for v in s.scalars(select(Van)).all()}
        known: dict[str, list[tuple[str, int]]] = {}
        new: list[Reading] = []
        reader = csv.reader(io.StringIO(text))
        try:
            header = next(reader, None)
            if header is None or [h.strip() for h in header] != CSV_HEADER:
                raise bad("line 1: the header must be " + ",".join(CSV_HEADER))
            for row in reader:
                line = reader.line_num
                if not row or all(not c.strip() for c in row):
                    continue
                try:
                    new.append(import_row(s, row, vans, known))
                except ApiError as e:
                    raise bad(f"line {line}: {e.message}") from None
        except csv.Error as e:
            raise bad(f"line {reader.line_num}: {e}") from None
        s.add_all(new)
        s.commit()
        return {"imported": len(new)}


def import_row(
    s: Session,
    row: list[str],
    vans: dict[str, Van],
    known: dict[str, list[tuple[str, int]]],
) -> Reading:
    if len(row) != len(CSV_HEADER):
        raise bad(f"expected {len(CSV_HEADER)} columns, found {len(row)}")
    plate, read_at, odo, litres, cost, driver = (c.strip() for c in row)
    van = vans.get(plate)
    if van is None:
        raise bad(f"no van with plate {plate!r}")
    body: dict[str, Any] = {"vanId": van.id, "readAt": read_at, "driver": driver}
    try:
        body["odometerKm"] = int(odo)
    except ValueError:
        raise bad(f"odometerKm {odo!r} is not a whole number") from None
    for name, value in (("litres", litres), ("cost", cost)):
        if value != "":
            try:
                body[name] = float(value)
            except ValueError:
                raise bad(f"{name} {value!r} is not a number") from None
    data = validate(ReadingIn, body)
    if van.id not in known:
        known[van.id] = others(s, van.id, None)
    problem = fuel_problem(van, data.litres) or order_problem(
        known[van.id], data.readAt, data.odometerKm
    )
    if problem:
        raise bad(problem)
    known[van.id].append((data.readAt, data.odometerKm))
    return Reading(
        van_id=van.id,
        read_at=data.readAt,
        odometer_km=data.odometerKm,
        litres=data.litres,
        cost_cents=None if data.cost is None else to_cents(data.cost),
        driver=data.driver,
    )


@router.get("/{reading_id}")
async def read_reading(request: Request, reading_id: str) -> dict[str, Any]:
    with session(request) as s:
        return reading_json(get_reading(s, reading_id))


@router.patch("/{reading_id}")
async def update_reading(request: Request, reading_id: str) -> dict[str, Any]:
    data = validate(ReadingPatch, await body_json(request))
    no_nulls(data, ["vanId", "readAt", "odometerKm", "driver"])
    with session(request) as s:
        r = get_reading(s, reading_id)
        given = data.model_fields_set
        van = find_van(s, data.vanId) if data.vanId is not None else find_van(s, r.van_id)
        read_at = data.readAt if data.readAt is not None else r.read_at
        odo = data.odometerKm if data.odometerKm is not None else r.odometer_km
        litres = data.litres if "litres" in given else r.litres
        check_rules(s, van, read_at, odo, litres, r.id)
        r.van_id, r.read_at, r.odometer_km, r.litres = van.id, read_at, odo, litres
        if "cost" in given:
            r.cost_cents = None if data.cost is None else to_cents(data.cost)
        if data.driver is not None:
            r.driver = data.driver
        s.commit()
        return reading_json(r)


@router.delete("/{reading_id}", status_code=204)
async def delete_reading(request: Request, reading_id: str) -> Response:
    with session(request) as s:
        s.delete(get_reading(s, reading_id))
        s.commit()
        return Response(status_code=204)
