from __future__ import annotations

import uuid
from typing import Annotated, Any

from fastapi import APIRouter, Depends, Request, Response
from pydantic import ValidationError
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from .db import Reading, Van
from .deps import get_session, json_object, van_stats
from .errors import bad, conflict, not_found
from .models import VanIn, describe, reading_json, van_input, van_json

router = APIRouter()

SessionDep = Annotated[Session, Depends(get_session)]
FUELS = ("diesel", "petrol", "electric")


def _get(session: Session, van_id: str) -> Van:
    van = session.get(Van, van_id)
    if van is None:
        raise not_found(f"van {van_id} not found")
    return van


def _one(session: Session, van: Van) -> dict[str, Any]:
    return van_json(van, van_stats(session, [van.id])[van.id])


def _plate_taken(session: Session, plate: str, own_id: str | None) -> bool:
    q = select(Van.id).where(Van.plate == plate)
    if own_id is not None:
        q = q.where(Van.id != own_id)
    return session.execute(q).first() is not None


@router.get("")
async def list_vans(session: SessionDep, fuel: str | None = None) -> list[dict[str, Any]]:
    q = select(Van).order_by(Van.plate)
    if fuel is not None and fuel != "":
        if fuel not in FUELS:
            raise bad("fuel must be one of diesel, petrol, electric")
        q = q.where(Van.fuel == fuel)
    vans = list(session.execute(q).scalars())
    stats = van_stats(session, [v.id for v in vans])
    return [van_json(v, stats[v.id]) for v in vans]


@router.post("", status_code=201)
async def create_van(request: Request, session: SessionDep) -> dict[str, Any]:
    data = await json_object(request)
    try:
        body = VanIn.model_validate(data)
    except ValidationError as exc:
        raise bad(describe(exc)) from exc
    if _plate_taken(session, body.plate, None):
        raise conflict(f"plate {body.plate} is already taken")
    van = Van(
        id=str(uuid.uuid4()),
        plate=body.plate,
        make=body.make,
        fuel=body.fuel,
        tank_litres=body.tankLitres,
    )
    session.add(van)
    session.commit()
    return _one(session, van)


@router.get("/{van_id}")
async def get_van(van_id: str, session: SessionDep) -> dict[str, Any]:
    return _one(session, _get(session, van_id))


@router.get("/{van_id}/readings")
async def van_readings(van_id: str, session: SessionDep) -> list[dict[str, Any]]:
    _get(session, van_id)
    rows = session.execute(
        select(Reading)
        .where(Reading.van_id == van_id)
        .order_by(Reading.read_at, Reading.odometer_km, Reading.id)
    ).scalars()
    return [reading_json(r) for r in rows]


@router.patch("/{van_id}")
async def update_van(van_id: str, request: Request, session: SessionDep) -> dict[str, Any]:
    van = _get(session, van_id)
    data = await json_object(request)
    merged = {**van_input(van), **data}
    try:
        body = VanIn.model_validate(merged)
    except ValidationError as exc:
        raise bad(describe(exc)) from exc
    if _plate_taken(session, body.plate, van.id):
        raise conflict(f"plate {body.plate} is already taken")
    max_litres = session.execute(
        select(func.max(Reading.litres)).where(Reading.van_id == van.id)
    ).scalar_one_or_none()
    if max_litres is not None:
        if body.tankLitres is None:
            raise conflict("the van has readings with litres, so it needs a tank")
        if max_litres > body.tankLitres:
            raise conflict(
                f"a reading of this van took {max_litres} litres, more than the new tank"
            )
    van.plate = body.plate
    van.make = body.make
    van.fuel = body.fuel
    van.tank_litres = body.tankLitres
    session.commit()
    return _one(session, van)


@router.delete("/{van_id}", status_code=204)
async def delete_van(van_id: str, session: SessionDep) -> Response:
    van = _get(session, van_id)
    has = session.execute(select(Reading.id).where(Reading.van_id == van.id).limit(1)).first()
    if has is not None:
        raise conflict(f"van {van.plate} has readings and can't be removed")
    session.delete(van)
    session.commit()
    return Response(status_code=204)
