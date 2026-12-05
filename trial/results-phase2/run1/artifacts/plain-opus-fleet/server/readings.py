import csv
import io
import re
from datetime import UTC, datetime
from typing import Any

from fastapi import APIRouter, Body, HTTPException, Query, Request, Response
from fastapi.responses import JSONResponse
from pydantic import ValidationError
from sqlalchemy import func, select

from server.logic import apply_reading, check_reading, reading_input_dict, reading_json, session
from server.models import Reading, Van
from server.schemas import ReadingIn, error_message

router = APIRouter()

HEADER = ["plate", "readAt", "odometerKm", "litres", "cost", "driver"]


def parse_time(value: str | None, name: str) -> datetime | None:
    if value is None or value == "":
        return None
    try:
        dt = datetime.fromisoformat(value.strip().replace(" ", "+"))
    except ValueError as e:
        raise HTTPException(400, f"{name} must be a date-time") from e
    if dt.tzinfo is not None:
        dt = dt.astimezone(UTC).replace(tzinfo=None)
    return dt


def parse_int(value: str | None, name: str, minimum: int = 0) -> int | None:
    if value is None or value == "":
        return None
    if not re.fullmatch(r"-?\d+", value.strip()):
        raise HTTPException(400, f"{name} must be a whole number")
    n = int(value)
    if n < minimum:
        raise HTTPException(400, f"{name} must be at least {minimum}")
    return n


@router.get("")
async def list_readings(
    request: Request,
    van_id: str | None = Query(None, alias="vanId"),
    driver: str | None = None,
    read_at_gte: str | None = Query(None, alias="readAt.gte"),
    read_at_lt: str | None = Query(None, alias="readAt.lt"),
    odo_gte: str | None = Query(None, alias="odometerKm.gte"),
    odo_lte: str | None = Query(None, alias="odometerKm.lte"),
    limit: str | None = None,
    offset: str | None = None,
) -> dict[str, Any]:
    lim = parse_int(limit, "limit", 1)
    off = parse_int(offset, "offset", 0) or 0
    lim = 50 if lim is None else min(lim, 1000)
    conds: list[Any] = []
    if van_id:
        conds.append(Reading.van_id == van_id)
    if driver:
        conds.append(Reading.driver == driver)
    if (t := parse_time(read_at_gte, "readAt.gte")) is not None:
        conds.append(Reading.read_at >= t)
    if (t := parse_time(read_at_lt, "readAt.lt")) is not None:
        conds.append(Reading.read_at < t)
    if (n := parse_int(odo_gte, "odometerKm.gte")) is not None:
        conds.append(Reading.odometer_km >= n)
    if (n := parse_int(odo_lte, "odometerKm.lte")) is not None:
        conds.append(Reading.odometer_km <= n)
    with session(request) as s:
        total = s.scalar(select(func.count(Reading.id)).where(*conds)) or 0
        rows = s.scalars(
            select(Reading)
            .where(*conds)
            .order_by(Reading.read_at, Reading.odometer_km, Reading.id)
            .limit(lim)
            .offset(off)
        )
        return {"items": [reading_json(r) for r in rows], "total": total}


def csv_value(value: str, kind: str) -> Any:
    v = value.strip()
    if v == "":
        return None
    if kind == "int":
        return int(v) if re.fullmatch(r"\d+", v) else v
    try:
        return float(v)
    except ValueError:
        return v


@router.post("/import", status_code=201)
async def import_readings(request: Request) -> JSONResponse:
    raw = await request.body()
    try:
        text = raw.decode("utf-8-sig")
    except UnicodeDecodeError as e:
        raise HTTPException(400, "line 1: the file is not UTF-8 text") from e
    rows = list(csv.reader(io.StringIO(text)))
    if not rows or [h.strip() for h in rows[0]] != HEADER:
        raise HTTPException(400, f"line 1: the header must be {','.join(HEADER)}")
    imported = 0
    with session(request) as s:
        plates = {v.plate: v.id for v in s.scalars(select(Van))}
        for index, row in enumerate(rows[1:], start=2):
            if not row or all(not c.strip() for c in row):
                continue
            try:
                if len(row) != len(HEADER):
                    raise HTTPException(400, f"expected {len(HEADER)} fields, got {len(row)}")
                plate = row[0].strip()
                if plate not in plates:
                    raise HTTPException(400, f"unknown van: {plate}")
                candidate = {
                    "vanId": plates[plate],
                    "readAt": row[1].strip(),
                    "odometerKm": csv_value(row[2], "int"),
                    "litres": csv_value(row[3], "float"),
                    "cost": csv_value(row[4], "float"),
                    "driver": row[5].strip(),
                }
                try:
                    data = ReadingIn.model_validate(candidate)
                except ValidationError as e:
                    raise HTTPException(400, error_message(e)) from e
                _, t = check_reading(s, data, None)
                r = Reading()
                apply_reading(r, data, t)
                s.add(r)
                s.flush()
                imported += 1
            except HTTPException as e:
                s.rollback()
                raise HTTPException(400, f"line {index}: {e.detail}") from e
        s.commit()
    return JSONResponse({"imported": imported}, status_code=201)


@router.post("", status_code=201)
async def create_reading(request: Request, body: ReadingIn) -> dict[str, Any]:
    with session(request) as s:
        _, t = check_reading(s, body, None)
        r = Reading()
        apply_reading(r, body, t)
        s.add(r)
        s.commit()
        return reading_json(r)


def get_reading(s: Any, reading_id: str) -> Reading:
    r: Reading | None = s.get(Reading, reading_id)
    if r is None:
        raise HTTPException(404, f"reading {reading_id} not found")
    return r


@router.get("/{reading_id}")
async def read_reading(request: Request, reading_id: str) -> dict[str, Any]:
    with session(request) as s:
        return reading_json(get_reading(s, reading_id))


@router.patch("/{reading_id}")
async def update_reading(
    request: Request, reading_id: str, body: dict[str, Any] = Body(...)
) -> dict[str, Any]:
    with session(request) as s:
        r = get_reading(s, reading_id)
        merged = reading_input_dict(r)
        merged.update({k: v for k, v in body.items() if k in merged})
        try:
            data = ReadingIn.model_validate(merged)
        except ValidationError as e:
            raise HTTPException(400, error_message(e)) from e
        _, t = check_reading(s, data, r.id)
        apply_reading(r, data, t)
        s.commit()
        return reading_json(r)


@router.delete("/{reading_id}", status_code=204)
async def delete_reading(request: Request, reading_id: str) -> Response:
    with session(request) as s:
        s.delete(get_reading(s, reading_id))
        s.commit()
        return Response(status_code=204)
