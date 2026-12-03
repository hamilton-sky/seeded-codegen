"""/trucks: the fleet, its workshop moves, and a truck's shipments."""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Response
from sqlalchemy import select

from server.common import (
    ORDER,
    TRUCK_AVAILABLE,
    TRUCK_MAINTENANCE,
    TRUCK_ON_ROUTE,
    shipment_counts,
    shipment_view,
    truck_out,
    truck_view,
)
from server.errors import bad_request, conflict
from server.lookup import SessionDep, find_truck
from server.schemas import TruckIn, TruckPatch, given
from server.tables import ShipmentRow, TruckRow

router = APIRouter(prefix="/trucks")


@router.get("")
async def list_trucks(
    session: SessionDep,
    status: str | None = None,
) -> list[dict[str, Any]]:
    stmt = select(TruckRow).order_by(ORDER)
    if status is not None:
        stmt = stmt.where(TruckRow.status == status)
    trucks = list(session.scalars(stmt))
    counts = shipment_counts(session, [t.id for t in trucks])
    return [truck_out(t, counts.get(t.id, 0)) for t in trucks]


@router.post("", status_code=201)
async def create_truck(body: TruckIn, session: SessionDep) -> dict[str, Any]:
    if session.scalar(select(TruckRow.id).where(TruckRow.plate == body.plate)) is not None:
        raise conflict("a truck with this plate already exists")
    truck = TruckRow(plate=body.plate, capacity_kg=body.capacity_kg, status=TRUCK_AVAILABLE)
    session.add(truck)
    session.commit()
    return truck_view(session, truck)


@router.get("/{truck_id}")
async def get_truck(truck_id: str, session: SessionDep) -> dict[str, Any]:
    return truck_view(session, find_truck(session, truck_id))


@router.patch("/{truck_id}")
async def update_truck(truck_id: str, body: TruckPatch, session: SessionDep) -> dict[str, Any]:
    truck = find_truck(session, truck_id)
    changes = given(body)  # a status sent here is ignored: only what the model declares is read
    if "plate" in changes:
        plate = changes["plate"]
        if plate is None:
            raise bad_request("plate cannot be empty")
        clash = session.scalar(
            select(TruckRow.id).where(TruckRow.plate == plate, TruckRow.id != truck.id)
        )
        if clash is not None:
            raise conflict("a truck with this plate already exists")
        truck.plate = plate
    if "capacity_kg" in changes:
        if changes["capacity_kg"] is None:
            raise bad_request("capacityKg must be a positive number")
        truck.capacity_kg = changes["capacity_kg"]
    session.commit()
    return truck_view(session, truck)


@router.delete("/{truck_id}", status_code=204)
async def delete_truck(truck_id: str, session: SessionDep) -> Response:
    truck = find_truck(session, truck_id)
    if session.scalar(select(ShipmentRow.id).where(ShipmentRow.truck_id == truck.id).limit(1)):
        raise conflict("this truck still has shipments")
    session.delete(truck)
    session.commit()
    return Response(status_code=204)


@router.get("/{truck_id}/shipments")
async def list_truck_shipments(truck_id: str, session: SessionDep) -> list[dict[str, Any]]:
    truck = find_truck(session, truck_id)
    shipments = session.scalars(
        select(ShipmentRow).where(ShipmentRow.truck_id == truck.id).order_by(ORDER)
    )
    return [shipment_view(session, s) for s in shipments]


@router.post("/{truck_id}/service")
async def send_to_workshop(truck_id: str, session: SessionDep) -> dict[str, Any]:
    truck = find_truck(session, truck_id)
    if truck.status == TRUCK_ON_ROUTE:
        raise conflict("a truck out on the road cannot go to the workshop")
    if truck.status != TRUCK_AVAILABLE:
        raise conflict("this truck is already in the workshop")
    truck.status = TRUCK_MAINTENANCE
    session.commit()
    return truck_view(session, truck)


@router.post("/{truck_id}/release")
async def release_from_workshop(truck_id: str, session: SessionDep) -> dict[str, Any]:
    truck = find_truck(session, truck_id)
    if truck.status != TRUCK_MAINTENANCE:
        raise conflict("only a truck in the workshop can be released")
    truck.status = TRUCK_AVAILABLE
    session.commit()
    return truck_view(session, truck)
