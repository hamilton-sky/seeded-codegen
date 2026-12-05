"""The /vans router."""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Request, Response
from sqlalchemy import select
from sqlalchemy.orm import Session

from .db import Reading, Van
from .logic import reading_json, van_json, van_stats
from .schemas import VanIn, VanPatch, bad, conflict, no_nulls, not_found, validate
from .session import body_json, session

router = APIRouter()


def get_van(s: Session, van_id: str) -> Van:
    van = s.get(Van, van_id)
    if van is None:
        raise not_found(f"no van with id {van_id}")
    return van


def check_tank(fuel: str, tank: float | None) -> None:
    if fuel == "electric" and tank is not None:
        raise bad("an electric van has no tank: leave tankLitres out")
    if fuel != "electric" and tank is None:
        raise bad(f"a {fuel} van needs tankLitres")


def check_plate_free(s: Session, plate: str, own_id: str | None) -> None:
    other = s.scalars(select(Van).where(Van.plate == plate)).first()
    if other is not None and other.id != own_id:
        raise conflict(f"plate {plate} is already taken")


def one(s: Session, van: Van) -> dict[str, Any]:
    return van_json(van, van_stats(s, [van.id]))


@router.get("")
async def list_vans(request: Request, fuel: str | None = None) -> list[dict[str, Any]]:
    with session(request) as s:
        q = select(Van).order_by(Van.plate)
        if fuel is not None and fuel != "":
            if fuel not in ("diesel", "petrol", "electric"):
                raise bad("fuel must be diesel, petrol or electric")
            q = q.where(Van.fuel == fuel)
        vans = s.scalars(q).all()
        stats = van_stats(s)
        return [van_json(v, stats) for v in vans]


@router.post("", status_code=201)
async def create_van(request: Request) -> dict[str, Any]:
    data = validate(VanIn, await body_json(request))
    with session(request) as s:
        check_tank(data.fuel, data.tankLitres)
        check_plate_free(s, data.plate, None)
        van = Van(
            plate=data.plate, make=data.make, fuel=data.fuel, tank_litres=data.tankLitres
        )
        s.add(van)
        s.commit()
        return one(s, van)


@router.get("/{van_id}")
async def read_van(request: Request, van_id: str) -> dict[str, Any]:
    with session(request) as s:
        return one(s, get_van(s, van_id))


@router.get("/{van_id}/readings")
async def van_readings(request: Request, van_id: str) -> list[dict[str, Any]]:
    with session(request) as s:
        get_van(s, van_id)
        rows = s.scalars(
            select(Reading)
            .where(Reading.van_id == van_id)
            .order_by(Reading.read_at, Reading.odometer_km, Reading.id)
        ).all()
        return [reading_json(r) for r in rows]


@router.patch("/{van_id}")
async def update_van(request: Request, van_id: str) -> dict[str, Any]:
    raw = await body_json(request)
    data = validate(VanPatch, raw)
    no_nulls(data, ["plate", "make", "fuel"])
    with session(request) as s:
        van = get_van(s, van_id)
        given = data.model_fields_set
        plate = data.plate if data.plate is not None else van.plate
        make = data.make if data.make is not None else van.make
        fuel = data.fuel if data.fuel is not None else van.fuel
        if "tankLitres" in given:
            tank = data.tankLitres
        elif fuel == "electric":
            tank = None
        else:
            tank = van.tank_litres
        check_tank(fuel, tank)
        check_plate_free(s, plate, van.id)
        readings = s.scalars(select(Reading).where(Reading.van_id == van.id)).all()
        for r in readings:
            if r.litres is None:
                continue
            if fuel == "electric":
                raise conflict("the van has readings with litres, so it can't be electric")
            if tank is not None and r.litres > tank:
                raise conflict(
                    f"the van has a reading of {r.litres} litres, more than a {tank} l tank"
                )
        van.plate, van.make, van.fuel, van.tank_litres = plate, make, fuel, tank
        s.commit()
        return one(s, van)


@router.delete("/{van_id}", status_code=204)
async def delete_van(request: Request, van_id: str) -> Response:
    with session(request) as s:
        van = get_van(s, van_id)
        if s.scalars(select(Reading.id).where(Reading.van_id == van.id)).first():
            raise conflict(f"van {van.plate} has readings and can't be removed")
        s.delete(van)
        s.commit()
        return Response(status_code=204)
