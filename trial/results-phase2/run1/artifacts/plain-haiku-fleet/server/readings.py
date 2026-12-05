"""The /readings routes, including the CSV import."""

from fastapi import APIRouter, Request
from fastapi.responses import JSONResponse, Response
from sqlalchemy import func, select
from sqlalchemy.orm import Session, sessionmaker

from .db import ReadingRow
from .errors import ApiError
from .csvimport import import_csv
from .rules import find_reading, parse_int, parse_time, reading_json, write_reading
from .schemas import ReadingIn, parse_model, read_body


def make_readings_router(sessions: sessionmaker[Session]) -> APIRouter:
    router = APIRouter()

    @router.get("")
    async def list_readings(request: Request) -> JSONResponse:
        params = request.query_params
        stmt = select(ReadingRow)
        if (value := params.get("vanId")) is not None:
            stmt = stmt.where(ReadingRow.van_id == value)
        if (value := params.get("driver")) is not None:
            stmt = stmt.where(ReadingRow.driver == value)
        if (value := params.get("readAt.gte")) is not None:
            stmt = stmt.where(ReadingRow.read_at >= parse_time(value))
        if (value := params.get("readAt.lt")) is not None:
            stmt = stmt.where(ReadingRow.read_at < parse_time(value))
        if (value := params.get("odometerKm.gte")) is not None:
            stmt = stmt.where(ReadingRow.odometer_km >= parse_int(value))
        if (value := params.get("odometerKm.lte")) is not None:
            stmt = stmt.where(ReadingRow.odometer_km <= parse_int(value))
        limit = parse_int(params.get("limit", "50"))
        offset = parse_int(params.get("offset", "0"))
        if limit < 1 or offset < 0:
            raise ApiError(400, "limit must be at least 1 and offset at least 0")
        with sessions() as session:
            total = session.scalar(select(func.count()).select_from(stmt.subquery())) or 0
            rows = session.scalars(
                stmt.order_by(ReadingRow.read_at, ReadingRow.id).limit(limit).offset(offset)
            ).all()
            return JSONResponse({"items": [reading_json(row) for row in rows], "total": total})

    @router.post("", status_code=201)
    async def create_reading(request: Request) -> JSONResponse:
        data = parse_model(ReadingIn, await read_body(request))
        with sessions() as session, session.begin():
            row = write_reading(session, data, None)
            return JSONResponse(reading_json(row), status_code=201)

    @router.post("/import", status_code=201)
    async def import_readings(request: Request) -> JSONResponse:
        raw = await request.body()
        try:
            text = raw.decode("utf-8-sig")
        except UnicodeDecodeError as error:
            raise ApiError(400, "the file must be UTF-8 text") from error
        with sessions() as session, session.begin():
            imported = import_csv(session, text)
        return JSONResponse({"imported": imported}, status_code=201)

    @router.get("/{reading_id}")
    async def get_reading(reading_id: str) -> JSONResponse:
        with sessions() as session:
            return JSONResponse(reading_json(find_reading(session, reading_id)))

    @router.patch("/{reading_id}")
    async def update_reading(reading_id: str, request: Request) -> JSONResponse:
        body = await read_body(request)
        with sessions() as session, session.begin():
            row = find_reading(session, reading_id)
            data = parse_model(ReadingIn, {**reading_json(row), **body})
            row = write_reading(session, data, row)
            return JSONResponse(reading_json(row))

    @router.delete("/{reading_id}", status_code=204)
    async def delete_reading(reading_id: str) -> Response:
        with sessions() as session, session.begin():
            session.delete(find_reading(session, reading_id))
        return Response(status_code=204)

    return router
