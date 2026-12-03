"""/shipments: planning, loading, the road moves and the paged, filterable list."""

from __future__ import annotations

from typing import Annotated, Any

from fastapi import APIRouter, Query, Response
from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session

from server.common import (
    CANCELLED,
    DELIVERED,
    IN_TRANSIT,
    LOADING,
    ORDER,
    PLANNED,
    PRIORITIES,
    REFUSED,
    TRUCK_AVAILABLE,
    TRUCK_MAINTENANCE,
    TRUCK_ON_ROUTE,
    Totals,
    package_totals,
    shipment_out,
    shipment_view,
)
from server.errors import bad_request, conflict
from server.lookup import SessionDep, find_shipment, find_truck, package_count
from server.schemas import ShipmentIn, ShipmentPatch, given
from server.tables import PackageRow, ShipmentRow, TruckRow

router = APIRouter(prefix="/shipments")

EDITABLE = (PLANNED, LOADING)


def _check_priority(value: str) -> str:
    if value not in PRIORITIES:
        raise bad_request("priority must be standard or express")
    return value


def _reference_taken(session: Session, reference: str, except_id: str | None = None) -> bool:
    stmt = select(ShipmentRow.id).where(ShipmentRow.reference == reference)
    if except_id is not None:
        stmt = stmt.where(ShipmentRow.id != except_id)
    return session.scalar(stmt) is not None


def _truck_for_plan(session: Session, truck_id: str) -> TruckRow:
    truck = session.get(TruckRow, truck_id)
    if truck is None:
        raise bad_request("no such truck")
    if truck.status == TRUCK_MAINTENANCE:
        raise conflict("this truck is in the workshop and cannot take new shipments")
    return truck


def _view(session: Session, shipment: ShipmentRow) -> dict[str, Any]:
    return shipment_view(session, shipment)


@router.get("")
async def list_shipments(
    session: SessionDep,
    status: str | None = None,
    priority: str | None = None,
    destination: str | None = None,
    truck_id: Annotated[str | None, Query(alias="truckId")] = None,
    limit: Annotated[int, Query(ge=1)] = 15,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> dict[str, Any]:
    stmt = select(ShipmentRow)
    if status is not None:
        stmt = stmt.where(ShipmentRow.status == status)
    if priority is not None:
        stmt = stmt.where(ShipmentRow.priority == priority)
    if destination is not None:
        stmt = stmt.where(ShipmentRow.destination == destination)
    if truck_id is not None:
        stmt = stmt.where(ShipmentRow.truck_id == truck_id)
    total = session.scalar(select(func.count()).select_from(stmt.subquery())) or 0
    page = list(session.scalars(stmt.order_by(ORDER).offset(offset).limit(limit)))
    totals = package_totals(session, [s.id for s in page])
    items = [shipment_out(s, totals.get(s.id, Totals())) for s in page]
    return {"items": items, "total": int(total)}


@router.post("", status_code=201)
async def create_shipment(body: ShipmentIn, session: SessionDep) -> dict[str, Any]:
    priority = _check_priority(body.priority or "standard")
    truck = _truck_for_plan(session, body.truck_id)
    if _reference_taken(session, body.reference):
        raise conflict("a shipment with this reference already exists")
    shipment = ShipmentRow(
        reference=body.reference,
        origin=body.origin,
        destination=body.destination,
        priority=priority,
        truck_id=truck.id,
        status=PLANNED,
    )
    session.add(shipment)
    session.commit()
    return _view(session, shipment)


@router.get("/{shipment_id}")
async def get_shipment(shipment_id: str, session: SessionDep) -> dict[str, Any]:
    return _view(session, find_shipment(session, shipment_id))


@router.patch("/{shipment_id}")
async def update_shipment(
    shipment_id: str, body: ShipmentPatch, session: SessionDep
) -> dict[str, Any]:
    shipment = find_shipment(session, shipment_id)
    changes = given(body)  # a status sent here is ignored
    if shipment.status not in EDITABLE:
        raise conflict("only a planned or loading shipment can be changed")
    for name in ("reference", "origin", "destination", "truck_id", "priority"):
        if name in changes and changes[name] is None:
            raise bad_request(f"{name} cannot be empty")
    if "reference" in changes and changes["reference"] != shipment.reference:
        if _reference_taken(session, changes["reference"], shipment.id):
            raise conflict("a shipment with this reference already exists")
    if "priority" in changes:
        _check_priority(changes["priority"])
    if "truck_id" in changes and changes["truck_id"] != shipment.truck_id:
        if shipment.status != PLANNED:
            raise conflict("the truck can only be changed while the shipment is planned")
        truck = _truck_for_plan(session, changes["truck_id"])
        shipment.truck_id = truck.id
    for name in ("reference", "origin", "destination", "priority"):
        if name in changes:
            setattr(shipment, name, changes[name])
    session.commit()
    return _view(session, shipment)


@router.delete("/{shipment_id}", status_code=204)
async def delete_shipment(shipment_id: str, session: SessionDep) -> Response:
    shipment = find_shipment(session, shipment_id)
    if shipment.status == IN_TRANSIT:
        raise conflict("a shipment out on the road cannot be removed")
    session.execute(delete(PackageRow).where(PackageRow.shipment_id == shipment.id))
    session.delete(shipment)
    session.commit()
    return Response(status_code=204)


@router.post("/{shipment_id}/load")
async def load(shipment_id: str, session: SessionDep) -> dict[str, Any]:
    shipment = find_shipment(session, shipment_id)
    if shipment.status != PLANNED:
        raise conflict("only a planned shipment can start loading")
    if package_count(session, shipment.id) == 0:
        raise conflict("a shipment needs at least one package before loading")
    shipment.status = LOADING
    session.commit()
    return _view(session, shipment)


@router.post("/{shipment_id}/depart")
async def depart(shipment_id: str, session: SessionDep) -> dict[str, Any]:
    shipment = find_shipment(session, shipment_id)
    if shipment.status != LOADING:
        raise conflict("only a loading shipment can leave")
    totals = package_totals(session, [shipment.id]).get(shipment.id)
    if totals is None or totals.package_count == 0:
        raise conflict("a shipment needs at least one package to leave")
    truck = find_truck(session, shipment.truck_id)
    if truck.status == TRUCK_ON_ROUTE:
        raise conflict("the truck is out on the road with another shipment")
    if truck.status != TRUCK_AVAILABLE:
        raise conflict("the truck is in the workshop")
    if totals.weight_kg > truck.capacity_kg:
        raise conflict(
            f"packages weigh {totals.weight_kg:g} kg, more than the truck can carry "
            f"({truck.capacity_kg:g} kg)"
        )
    shipment.status = IN_TRANSIT
    truck.status = TRUCK_ON_ROUTE
    session.commit()
    return _view(session, shipment)


def _finish_on_road(session: Session, shipment_id: str, status: str) -> dict[str, Any]:
    shipment = find_shipment(session, shipment_id)
    if shipment.status != IN_TRANSIT:
        raise conflict("only a shipment out on the road can be delivered or refused")
    truck = find_truck(session, shipment.truck_id)
    shipment.status = status
    truck.status = TRUCK_AVAILABLE
    session.commit()
    return _view(session, shipment)


@router.post("/{shipment_id}/deliver")
async def deliver(shipment_id: str, session: SessionDep) -> dict[str, Any]:
    return _finish_on_road(session, shipment_id, DELIVERED)


@router.post("/{shipment_id}/refuse")
async def refuse(shipment_id: str, session: SessionDep) -> dict[str, Any]:
    return _finish_on_road(session, shipment_id, REFUSED)


@router.post("/{shipment_id}/cancel")
async def cancel(shipment_id: str, session: SessionDep) -> dict[str, Any]:
    shipment = find_shipment(session, shipment_id)
    if shipment.status not in EDITABLE:
        raise conflict("only a planned or loading shipment can be cancelled")
    shipment.status = CANCELLED
    session.commit()
    return _view(session, shipment)
