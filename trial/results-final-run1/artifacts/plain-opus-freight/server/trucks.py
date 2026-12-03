"""/trucks"""

from __future__ import annotations

from typing import Any, Literal

from fastapi import APIRouter, Depends, Response
from sqlalchemy import select
from sqlalchemy.orm import Session

from server.db import get_session
from server.errors import conflict, not_found
from server.models import Shipment, Truck
from server.schemas import TruckCreate, TruckUpdate, changes
from server.serialize import next_seq, shipment_json, truck_json

router = APIRouter()

TruckStatus = Literal["available", "on-route", "maintenance"]


def load_truck(session: Session, truck_id: str) -> Truck:
    truck = session.get(Truck, truck_id)
    if truck is None:
        raise not_found(f"truck {truck_id} not found")
    return truck


def _plate_taken(session: Session, plate: str, except_id: str | None = None) -> bool:
    existing = session.scalar(select(Truck).where(Truck.plate == plate))
    return existing is not None and existing.id != except_id


@router.get("")
def list_trucks(
    status: TruckStatus | None = None, session: Session = Depends(get_session)
) -> list[dict[str, Any]]:
    query = select(Truck).order_by(Truck.seq)
    if status is not None:
        query = query.where(Truck.status == status)
    return [truck_json(t) for t in session.scalars(query)]


@router.post("", status_code=201)
def create_truck(body: TruckCreate, session: Session = Depends(get_session)) -> dict[str, Any]:
    if _plate_taken(session, body.plate):
        raise conflict(f"plate {body.plate} is already taken")
    truck = Truck(
        seq=next_seq(session, Truck), plate=body.plate, capacity_kg=body.capacity_kg, status="available"
    )
    session.add(truck)
    session.commit()
    return truck_json(truck)


@router.get("/{truck_id}")
def get_truck(truck_id: str, session: Session = Depends(get_session)) -> dict[str, Any]:
    return truck_json(load_truck(session, truck_id))


@router.patch("/{truck_id}")
def update_truck(
    truck_id: str, body: TruckUpdate, session: Session = Depends(get_session)
) -> dict[str, Any]:
    truck = load_truck(session, truck_id)
    data = changes(body)
    plate = data.get("plate")
    if isinstance(plate, str) and _plate_taken(session, plate, truck.id):
        raise conflict(f"plate {plate} is already taken")
    for key, value in data.items():
        setattr(truck, key, value)
    session.commit()
    return truck_json(truck)


@router.delete("/{truck_id}", status_code=204)
def delete_truck(truck_id: str, session: Session = Depends(get_session)) -> Response:
    truck = load_truck(session, truck_id)
    if truck.shipments:
        raise conflict("truck still has shipments and cannot be removed")
    session.delete(truck)
    session.commit()
    return Response(status_code=204)


@router.get("/{truck_id}/shipments")
def truck_shipments(truck_id: str, session: Session = Depends(get_session)) -> list[dict[str, Any]]:
    truck = load_truck(session, truck_id)
    rows = session.scalars(select(Shipment).where(Shipment.truck_id == truck.id).order_by(Shipment.seq))
    return [shipment_json(s) for s in rows]


@router.post("/{truck_id}/service")
def service_truck(truck_id: str, session: Session = Depends(get_session)) -> dict[str, Any]:
    truck = load_truck(session, truck_id)
    if truck.status != "available":
        raise conflict(f"only an available truck can go to the workshop (truck is {truck.status})")
    truck.status = "maintenance"
    session.commit()
    return truck_json(truck)


@router.post("/{truck_id}/release")
def release_truck(truck_id: str, session: Session = Depends(get_session)) -> dict[str, Any]:
    truck = load_truck(session, truck_id)
    if truck.status != "maintenance":
        raise conflict(f"only a truck in the workshop can be released (truck is {truck.status})")
    truck.status = "available"
    session.commit()
    return truck_json(truck)
