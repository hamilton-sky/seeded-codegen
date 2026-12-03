"""/shipments: planned onto trucks, loaded, sent out."""

from typing import Annotated

from fastapi import APIRouter, Depends, Query, Response
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from server.db import get_session, next_seq
from server.errors import bad_request, conflict, not_found
from server.models import EDITABLE_SHIPMENT_STATUSES, Package, Shipment, Truck
from server.schemas import ShipmentCreate, ShipmentUpdate
from server.serialize import Json, package_json, shipment_json, shipment_packages, total_weight

router = APIRouter()
DB = Annotated[Session, Depends(get_session)]
FINISHED = ("delivered", "refused", "cancelled")


def get_shipment(db: Session, shipment_id: str) -> Shipment:
    shipment = db.get(Shipment, shipment_id)
    if shipment is None:
        raise not_found(f"Shipment {shipment_id} not found")
    return shipment


def _truck_for_plan(db: Session, truck_id: str) -> Truck:
    truck = db.get(Truck, truck_id)
    if truck is None:
        raise bad_request(f"truckId: unknown truck {truck_id}")
    return truck


def _reference_taken(db: Session, reference: str, except_id: str | None = None) -> bool:
    other = db.scalar(select(Shipment).where(Shipment.reference == reference))
    return other is not None and other.id != except_id


@router.get("")
def list_shipments(
    db: DB,
    status: str | None = Query(default=None),
    priority: str | None = Query(default=None),
    destination: str | None = Query(default=None),
    truck_id: str | None = Query(default=None, alias="truckId"),
    limit: int = Query(default=15, ge=0),
    offset: int = Query(default=0, ge=0),
) -> Json:
    conditions = []
    if status is not None:
        conditions.append(Shipment.status == status)
    if priority is not None:
        conditions.append(Shipment.priority == priority)
    if destination is not None:
        conditions.append(Shipment.destination == destination)
    if truck_id is not None:
        conditions.append(Shipment.truck_id == truck_id)
    total = db.scalar(select(func.count()).select_from(Shipment).where(*conditions)) or 0
    rows = db.scalars(select(Shipment).where(*conditions).order_by(Shipment.seq).limit(limit).offset(offset))
    return {"items": [shipment_json(db, s) for s in rows], "total": int(total)}


@router.post("", status_code=201)
def create_shipment(body: ShipmentCreate, db: DB) -> Json:
    truck = _truck_for_plan(db, body.truck_id)
    if _reference_taken(db, body.reference):
        raise conflict(f"Reference {body.reference} is already used")
    if truck.status == "maintenance":
        raise conflict("A truck in the workshop cannot be given new shipments")
    shipment = Shipment(
        seq=next_seq(db, Shipment),
        reference=body.reference,
        origin=body.origin,
        destination=body.destination,
        priority=body.priority,
        truck_id=truck.id,
        status="planned",
    )
    db.add(shipment)
    db.commit()
    return shipment_json(db, shipment)


@router.get("/{shipment_id}")
def read_shipment(shipment_id: str, db: DB) -> Json:
    return shipment_json(db, get_shipment(db, shipment_id))


@router.patch("/{shipment_id}")
def update_shipment(shipment_id: str, body: ShipmentUpdate, db: DB) -> Json:
    shipment = get_shipment(db, shipment_id)
    body.reject_nulls()
    if body.truck_id is not None and body.truck_id != shipment.truck_id:
        truck = _truck_for_plan(db, body.truck_id)
        if shipment.status not in EDITABLE_SHIPMENT_STATUSES:
            raise conflict(f"A shipment that is {shipment.status} cannot move to another truck")
        if truck.status == "maintenance":
            raise conflict("A truck in the workshop cannot be given new shipments")
    if shipment.status in FINISHED:
        raise conflict(f"A {shipment.status} shipment is finished and cannot be changed")
    if body.reference is not None:
        if _reference_taken(db, body.reference, shipment.id):
            raise conflict(f"Reference {body.reference} is already used")
        shipment.reference = body.reference
    if body.origin is not None:
        shipment.origin = body.origin
    if body.destination is not None:
        shipment.destination = body.destination
    if body.priority is not None:
        shipment.priority = body.priority
    if body.truck_id is not None:
        shipment.truck_id = body.truck_id
    db.commit()
    return shipment_json(db, shipment)


@router.delete("/{shipment_id}", status_code=204)
def delete_shipment(shipment_id: str, db: DB) -> Response:
    shipment = get_shipment(db, shipment_id)
    if shipment.status == "in-transit":
        raise conflict("A shipment out on the road cannot be removed")
    for package in shipment_packages(db, shipment.id):
        db.delete(package)
    db.delete(shipment)
    db.commit()
    return Response(status_code=204)


@router.get("/{shipment_id}/packages")
def list_shipment_packages(shipment_id: str, db: DB) -> list[Json]:
    shipment = get_shipment(db, shipment_id)
    return [package_json(p) for p in shipment_packages(db, shipment.id)]


@router.post("/{shipment_id}/load")
def load_shipment(shipment_id: str, db: DB) -> Json:
    shipment = get_shipment(db, shipment_id)
    if shipment.status != "planned":
        raise conflict(f"Only a planned shipment can start loading (this one is {shipment.status})")
    count = db.scalar(select(func.count()).select_from(Package).where(Package.shipment_id == shipment.id))
    if not count:
        raise conflict("A shipment needs at least one package before loading")
    shipment.status = "loading"
    db.commit()
    return shipment_json(db, shipment)


@router.post("/{shipment_id}/depart")
def depart_shipment(shipment_id: str, db: DB) -> Json:
    shipment = get_shipment(db, shipment_id)
    if shipment.status != "loading":
        raise conflict(f"Only a shipment being loaded can leave (this one is {shipment.status})")
    truck = db.get(Truck, shipment.truck_id)
    if truck is None or truck.status != "available":
        state = truck.status if truck else "missing"
        raise conflict(f"The truck must be free to leave (it is {state})")
    weight = total_weight(db, shipment.id)
    if weight > truck.capacity_kg + 1e-9:
        raise conflict(f"The packages weigh {weight:g} kg, more than the truck's {truck.capacity_kg:g} kg")
    shipment.status = "in-transit"
    truck.status = "on-route"
    db.commit()
    return shipment_json(db, shipment)


def _arrive(db: Session, shipment_id: str, outcome: str) -> Json:
    shipment = get_shipment(db, shipment_id)
    if shipment.status != "in-transit":
        raise conflict(f"Only a shipment on the road can be {outcome} (this one is {shipment.status})")
    shipment.status = outcome
    truck = db.get(Truck, shipment.truck_id)
    if truck is not None and truck.status == "on-route":
        truck.status = "available"
    db.commit()
    return shipment_json(db, shipment)


@router.post("/{shipment_id}/deliver")
def deliver_shipment(shipment_id: str, db: DB) -> Json:
    return _arrive(db, shipment_id, "delivered")


@router.post("/{shipment_id}/refuse")
def refuse_shipment(shipment_id: str, db: DB) -> Json:
    return _arrive(db, shipment_id, "refused")


@router.post("/{shipment_id}/cancel")
def cancel_shipment(shipment_id: str, db: DB) -> Json:
    shipment = get_shipment(db, shipment_id)
    if shipment.status not in EDITABLE_SHIPMENT_STATUSES:
        raise conflict(f"Only a shipment that has not left can be cancelled (this one is {shipment.status})")
    shipment.status = "cancelled"
    db.commit()
    return shipment_json(db, shipment)
