from typing import Any

from fastapi import APIRouter, Body, HTTPException, Request, Response
from pydantic import ValidationError
from sqlalchemy import func, select

from server.logic import reading_json, session, van_json
from server.models import Reading, Van
from server.schemas import VanIn, error_message

router = APIRouter()

FUELS = ("diesel", "petrol", "electric")


@router.get("")
async def list_vans(request: Request, fuel: str | None = None) -> list[dict[str, Any]]:
    if fuel is not None and fuel not in FUELS:
        raise HTTPException(400, "fuel must be one of diesel, petrol, electric")
    with session(request) as s:
        q = select(Van).order_by(Van.plate)
        if fuel is not None:
            q = q.where(Van.fuel == fuel)
        return [van_json(s, v) for v in s.scalars(q)]


@router.post("", status_code=201)
async def create_van(request: Request, body: VanIn) -> dict[str, Any]:
    with session(request) as s:
        if s.scalar(select(Van).where(Van.plate == body.plate)) is not None:
            raise HTTPException(409, f"plate {body.plate} is already taken")
        van = Van(plate=body.plate, make=body.make, fuel=body.fuel, tank_litres=body.tankLitres)
        s.add(van)
        s.commit()
        return van_json(s, van)


def get_van(s: Any, van_id: str) -> Van:
    van: Van | None = s.get(Van, van_id)
    if van is None:
        raise HTTPException(404, f"van {van_id} not found")
    return van


@router.get("/{van_id}")
async def read_van(request: Request, van_id: str) -> dict[str, Any]:
    with session(request) as s:
        return van_json(s, get_van(s, van_id))


@router.get("/{van_id}/readings")
async def van_readings(request: Request, van_id: str) -> list[dict[str, Any]]:
    with session(request) as s:
        get_van(s, van_id)
        rows = s.scalars(
            select(Reading)
            .where(Reading.van_id == van_id)
            .order_by(Reading.read_at, Reading.odometer_km, Reading.id)
        )
        return [reading_json(r) for r in rows]


@router.patch("/{van_id}")
async def update_van(request: Request, van_id: str, body: dict[str, Any] = Body(...)) -> dict[str, Any]:
    with session(request) as s:
        van = get_van(s, van_id)
        merged: dict[str, Any] = {
            "plate": van.plate,
            "make": van.make,
            "fuel": van.fuel,
            "tankLitres": van.tank_litres,
        }
        if body.get("fuel") == "electric" and "tankLitres" not in body:
            merged["tankLitres"] = None
        merged.update({k: v for k, v in body.items() if k in merged})
        try:
            data = VanIn.model_validate(merged)
        except ValidationError as e:
            raise HTTPException(400, error_message(e)) from e
        if data.plate != van.plate and s.scalar(select(Van).where(Van.plate == data.plate)) is not None:
            raise HTTPException(409, f"plate {data.plate} is already taken")
        max_litres = s.scalar(select(func.max(Reading.litres)).where(Reading.van_id == van.id))
        if max_litres is not None:
            if data.fuel == "electric":
                raise HTTPException(409, "this van has readings with litres, so it can't become electric")
            if data.tankLitres is not None and data.tankLitres < max_litres:
                raise HTTPException(409, f"a reading took {max_litres} litres, more than the new tank")
        van.plate = data.plate
        van.make = data.make
        van.fuel = data.fuel
        van.tank_litres = data.tankLitres
        s.commit()
        return van_json(s, van)


@router.delete("/{van_id}", status_code=204)
async def delete_van(request: Request, van_id: str) -> Response:
    with session(request) as s:
        van = get_van(s, van_id)
        if s.scalar(select(func.count(Reading.id)).where(Reading.van_id == van_id)):
            raise HTTPException(409, f"van {van.plate} has readings and can't be removed")
        s.delete(van)
        s.commit()
        return Response(status_code=204)
