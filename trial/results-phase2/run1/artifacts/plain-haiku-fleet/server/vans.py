"""The /vans routes."""

from fastapi import APIRouter, Request
from fastapi.responses import JSONResponse, Response
from sqlalchemy import func, select
from sqlalchemy.orm import Session, sessionmaker

from .db import ReadingRow, VanRow, new_id
from .errors import ApiError
from .rules import (
    EMPTY,
    check_van_readings,
    ensure_plate_free,
    find_van,
    reading_json,
    van_json,
    van_stats,
)
from .schemas import FUELS, VanIn, parse_model, read_body


def make_vans_router(sessions: sessionmaker[Session]) -> APIRouter:
    router = APIRouter()

    @router.get("")
    async def list_vans(request: Request) -> JSONResponse:
        fuel = request.query_params.get("fuel")
        if fuel is not None and fuel not in FUELS:
            raise ApiError(400, "fuel must be diesel, petrol or electric")
        with sessions() as session:
            stmt = select(VanRow).order_by(VanRow.plate)
            if fuel is not None:
                stmt = stmt.where(VanRow.fuel == fuel)
            vans = session.scalars(stmt).all()
            stats = van_stats(session)
            return JSONResponse([van_json(van, stats.get(van.id, EMPTY)) for van in vans])

    @router.post("", status_code=201)
    async def create_van(request: Request) -> JSONResponse:
        data = parse_model(VanIn, await read_body(request))
        with sessions() as session, session.begin():
            ensure_plate_free(session, data.plate, None)
            van = VanRow(
                id=new_id(),
                plate=data.plate,
                make=data.make,
                fuel=data.fuel,
                tank_litres=data.tankLitres,
            )
            session.add(van)
            session.flush()
            return JSONResponse(van_json(van, EMPTY), status_code=201)

    @router.get("/{van_id}")
    async def get_van(van_id: str) -> JSONResponse:
        with sessions() as session:
            van = find_van(session, van_id)
            return JSONResponse(van_json(van, van_stats(session).get(van.id, EMPTY)))

    @router.get("/{van_id}/readings")
    async def list_van_readings(van_id: str) -> JSONResponse:
        with sessions() as session:
            van = find_van(session, van_id)
            rows = session.scalars(
                select(ReadingRow)
                .where(ReadingRow.van_id == van.id)
                .order_by(ReadingRow.read_at, ReadingRow.id)
            ).all()
            return JSONResponse([reading_json(row) for row in rows])

    @router.patch("/{van_id}")
    async def update_van(van_id: str, request: Request) -> JSONResponse:
        body = await read_body(request)
        with sessions() as session, session.begin():
            van = find_van(session, van_id)
            current = van_json(van, van_stats(session).get(van.id, EMPTY))
            data = parse_model(VanIn, {**current, **body})
            ensure_plate_free(session, data.plate, van.id)
            check_van_readings(session, van.id, data.fuel, data.tankLitres)
            van.plate = data.plate
            van.make = data.make
            van.fuel = data.fuel
            van.tank_litres = data.tankLitres
            session.flush()
            return JSONResponse(van_json(van, van_stats(session).get(van.id, EMPTY)))

    @router.delete("/{van_id}", status_code=204)
    async def delete_van(van_id: str) -> Response:
        with sessions() as session, session.begin():
            van = find_van(session, van_id)
            count = session.scalar(
                select(func.count()).select_from(ReadingRow).where(ReadingRow.van_id == van.id)
            )
            if count:
                raise ApiError(409, "a van with readings can't be removed")
            session.delete(van)
        return Response(status_code=204)

    return router
