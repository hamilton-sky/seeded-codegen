"""/shipments"""

from __future__ import annotations

from typing import Any, Literal

from fastapi import APIRouter, Depends, Query, Response
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from server.db import get_session
from server.errors import bad_request, conflict, not_found
from server.models import Shipment, Truck
from server.schemas import ShipmentCreate, ShipmentUpdate, changes
from server.serialize import next_seq, package_json, shipment_json

router = APIRouter()

ShipmentStatus = Literal["planned", "loading", "in-transit", "delivered", "refused", "cancelled"]
OPEN = ("planned", "loading")


def load_shipment(session: Session, shipment_id: str) -> Shipment:
    shipment = session.get(Shipment, shipment_id)
    if shipment is None:
        raise not_found(f"shipment {shipment_id} not found")
    return shipment


def _truck_for(session: Session, truck_id: str) -> Truck:
    truck = session.get(Truck, truck_id)
    if truck is None:
        raise bad_request(f"truck {truck_id} does not exist")
    if truck.status == "maintenance":
        raise conflict(f"truck {truck.plate} is in the workshop and cannot be given new shipments")
    return truck


def _reference_taken(session: Session, reference: str, except_id: str | None = None) -> bool:
    existing = session.scalar(select(Shipment).where(Shipment.reference == reference))
    return existing is not None and existing.id != except_id


@router.get("")
def list_shipments(
    status: ShipmentStatus | None = None,
    priority: Literal["standard", "express"] | None = None,
    destination: str | None = None,
    truck_id: str | None = Query(None, alias="truckId"),
    limit: int = Query(15, ge=0),
    offset: int = Query(0, ge=0),
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    query = select(Shipment)
    if status is not None:
        query = query.where(Shipment.status == status)
    if priority is not None:
        query = query.where(Shipment.priority == priority)
    if destination is not None:
        query = query.where(Shipment.destination == destination)
    if truck_id is not None:
        query = query.where(Shipment.truck_id == truck_id)
    total = session.scalar(select(func.count()).select_from(query.subquery())) or 0
    rows = session.scalars(query.order_by(Shipment.seq).limit(limit).offset(offset))
    return {"items": [shipment_json(s) for s in rows], "total": total}


@router.post("", status_code=201)
def create_shipment(body: ShipmentCreate, session: Session = Depends(get_session)) -> dict[str, Any]:
    truck = _truck_for(session, body.truck_id)
    if _reference_taken(session, body.reference):
        raise conflict(f"reference {body.reference} is already taken")
    shipment = Shipment(
        seq=next_seq(session, Shipment),
        reference=body.reference,
        origin=body.origin,
        destination=body.destination,
        priority=body.priority,
        truck_id=truck.id,
        status="planned",
    )
    session.add(shipment)
    session.commit()
    return shipment_json(shipment)


@router.get("/{shipment_id}")
def get_shipment(shipment_id: str, session: Session = Depends(get_session)) -> dict[str, Any]:
    return shipment_json(load_shipment(session, shipment_id))


@router.patch("/{shipment_id}")
def update_shipment(
    shipment_id: str, body: ShipmentUpdate, session: Session = Depends(get_session)
) -> dict[str, Any]:
    shipment = load_shipment(session, shipment_id)
    data = changes(body)
    truck_id = data.get("truck_id")
    if isinstance(truck_id, str) and truck_id != shipment.truck_id:
        if session.get(Truck, truck_id) is None:
            raise bad_request(f"truck {truck_id} does not exist")
        if shipment.status not in OPEN:
            raise conflict(f"a shipment that is {shipment.status} cannot change truck")
        _truck_for(session, truck_id)
    reference = data.get("reference")
    if isinstance(reference, str) and _reference_taken(session, reference, shipment.id):
        raise conflict(f"reference {reference} is already taken")
    for key, value in data.items():
        setattr(shipment, key, value)
    session.commit()
    session.refresh(shipment)
    return shipment_json(shipment)


@router.delete("/{shipment_id}", status_code=204)
def delete_shipment(shipment_id: str, session: Session = Depends(get_session)) -> Response:
    shipment = load_shipment(session, shipment_id)
    if shipment.status == "in-transit" and shipment.truck.status == "on-route":
        shipment.truck.status = "available"
    session.delete(shipment)
    session.commit()
    return Response(status_code=204)


@router.get("/{shipment_id}/packages")
def shipment_packages(shipment_id: str, session: Session = Depends(get_session)) -> list[dict[str, Any]]:
    shipment = load_shipment(session, shipment_id)
    return [package_json(p) for p in shipment.packages]


def _require(shipment: Shipment, allowed: tuple[str, ...], move: str) -> None:
    if shipment.status not in allowed:
        raise conflict(f"cannot {move} a shipment that is {shipment.status}")


@router.post("/{shipment_id}/load")
def load(shipment_id: str, session: Session = Depends(get_session)) -> dict[str, Any]:
    shipment = load_shipment(session, shipment_id)
    _require(shipment, ("planned",), "load")
    if not shipment.packages:
        raise conflict("a shipment needs at least one package before loading")
    shipment.status = "loading"
    session.commit()
    return shipment_json(shipment)


@router.post("/{shipment_id}/depart")
def depart(shipment_id: str, session: Session = Depends(get_session)) -> dict[str, Any]:
    shipment = load_shipment(session, shipment_id)
    _require(shipment, ("loading",), "depart")
    truck = shipment.truck
    if truck.status != "available":
        raise conflict(f"truck {truck.plate} is not free (it is {truck.status})")
    weight = sum(p.weight_kg for p in shipment.packages)
    if weight > truck.capacity_kg + 1e-9:
        raise conflict(f"packages weigh {weight:g} kg, more than truck {truck.plate} can carry")
    shipment.status = "in-transit"
    truck.status = "on-route"
    session.commit()
    return shipment_json(shipment)


def _finish(session: Session, shipment_id: str, status: str, move: str) -> dict[str, Any]:
    shipment = load_shipment(session, shipment_id)
    _require(shipment, ("in-transit",), move)
    shipment.status = status
    if shipment.truck.status == "on-route":
        shipment.truck.status = "available"
    session.commit()
    return shipment_json(shipment)


@router.post("/{shipment_id}/deliver")
def deliver(shipment_id: str, session: Session = Depends(get_session)) -> dict[str, Any]:
    return _finish(session, shipment_id, "delivered", "deliver")


@router.post("/{shipment_id}/refuse")
def refuse(shipment_id: str, session: Session = Depends(get_session)) -> dict[str, Any]:
    return _finish(session, shipment_id, "refused", "refuse")


@router.post("/{shipment_id}/cancel")
def cancel(shipment_id: str, session: Session = Depends(get_session)) -> dict[str, Any]:
    shipment = load_shipment(session, shipment_id)
    _require(shipment, OPEN, "cancel")
    shipment.status = "cancelled"
    session.commit()
    return shipment_json(shipment)
