"""/trucks: the fleet."""

from typing import Annotated

from fastapi import APIRouter, Depends, Query, Response
from sqlalchemy import select
from sqlalchemy.orm import Session

from server.db import get_session, next_seq
from server.errors import conflict, not_found
from server.models import Shipment, Truck
from server.schemas import TruckCreate, TruckUpdate
from server.serialize import Json, shipment_json, truck_json

router = APIRouter()
DB = Annotated[Session, Depends(get_session)]


def get_truck(db: Session, truck_id: str) -> Truck:
    truck = db.get(Truck, truck_id)
    if truck is None:
        raise not_found(f"Truck {truck_id} not found")
    return truck


def _plate_taken(db: Session, plate: str, except_id: str | None = None) -> bool:
    other = db.scalar(select(Truck).where(Truck.plate == plate))
    return other is not None and other.id != except_id


@router.get("")
def list_trucks(db: DB, status: str | None = Query(default=None)) -> list[Json]:
    stmt = select(Truck).order_by(Truck.seq)
    if status is not None:
        stmt = stmt.where(Truck.status == status)
    return [truck_json(db, t) for t in db.scalars(stmt)]


@router.post("", status_code=201)
def create_truck(body: TruckCreate, db: DB) -> Json:
    if _plate_taken(db, body.plate):
        raise conflict(f"Plate {body.plate} is already taken")
    truck = Truck(
        seq=next_seq(db, Truck), plate=body.plate, capacity_kg=body.capacity_kg, status="available"
    )
    db.add(truck)
    db.commit()
    return truck_json(db, truck)


@router.get("/{truck_id}")
def read_truck(truck_id: str, db: DB) -> Json:
    return truck_json(db, get_truck(db, truck_id))


@router.patch("/{truck_id}")
def update_truck(truck_id: str, body: TruckUpdate, db: DB) -> Json:
    truck = get_truck(db, truck_id)
    body.reject_nulls()
    if body.plate is not None:
        if _plate_taken(db, body.plate, truck.id):
            raise conflict(f"Plate {body.plate} is already taken")
        truck.plate = body.plate
    if body.capacity_kg is not None:
        truck.capacity_kg = body.capacity_kg
    db.commit()
    return truck_json(db, truck)


@router.delete("/{truck_id}", status_code=204)
def delete_truck(truck_id: str, db: DB) -> Response:
    truck = get_truck(db, truck_id)
    if db.scalar(select(Shipment.id).where(Shipment.truck_id == truck.id).limit(1)) is not None:
        raise conflict("This truck still has shipments and cannot be removed")
    db.delete(truck)
    db.commit()
    return Response(status_code=204)


@router.get("/{truck_id}/shipments")
def truck_shipments(truck_id: str, db: DB) -> list[Json]:
    truck = get_truck(db, truck_id)
    rows = db.scalars(select(Shipment).where(Shipment.truck_id == truck.id).order_by(Shipment.seq))
    return [shipment_json(db, s) for s in rows]


@router.post("/{truck_id}/service")
def service_truck(truck_id: str, db: DB) -> Json:
    truck = get_truck(db, truck_id)
    if truck.status != "available":
        raise conflict(f"Only a free truck can go to the workshop (this one is {truck.status})")
    truck.status = "maintenance"
    db.commit()
    return truck_json(db, truck)


@router.post("/{truck_id}/release")
def release_truck(truck_id: str, db: DB) -> Json:
    truck = get_truck(db, truck_id)
    if truck.status != "maintenance":
        raise conflict(f"Only a truck in the workshop can be released (this one is {truck.status})")
    truck.status = "available"
    db.commit()
    return truck_json(db, truck)
