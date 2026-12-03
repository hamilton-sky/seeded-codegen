"""/shipments: the paged collection, one shipment, its packages, and the moves that send it out."""

from typing import Annotated, Literal

from fastapi import APIRouter, Query, Response

from server import service
from server.deps import SessionDep
from server.schemas import PackageOut, ShipmentIn, ShipmentOut, ShipmentPage, ShipmentPatch
from server.statuses import ShipmentStatus

router = APIRouter(prefix="/shipments")


@router.get("", response_model=ShipmentPage)
def list_shipments(
    session: SessionDep,
    status: ShipmentStatus | None = None,
    priority: Literal["standard", "express"] | None = None,
    destination: str | None = None,
    truck_id: Annotated[str | None, Query(alias="truckId")] = None,
    limit: Annotated[int, Query(ge=1)] = 15,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> ShipmentPage:
    rows, total = service.list_shipments(session, status, priority, destination, truck_id, limit, offset)
    return ShipmentPage(items=service.shipment_outs(session, rows), total=total)


@router.post("", status_code=201, response_model=ShipmentOut)
def create_shipment(body: ShipmentIn, session: SessionDep) -> ShipmentOut:
    shipment = service.create_shipment(session, body)
    return service.shipment_outs(session, [shipment])[0]


@router.get("/{shipment_id}", response_model=ShipmentOut)
def get_shipment(shipment_id: str, session: SessionDep) -> ShipmentOut:
    return service.shipment_outs(session, [service.get_shipment(session, shipment_id)])[0]


@router.patch("/{shipment_id}", response_model=ShipmentOut)
def update_shipment(shipment_id: str, body: ShipmentPatch, session: SessionDep) -> ShipmentOut:
    shipment = service.update_shipment(session, service.get_shipment(session, shipment_id), body)
    return service.shipment_outs(session, [shipment])[0]


@router.delete("/{shipment_id}", status_code=204)
def delete_shipment(shipment_id: str, session: SessionDep) -> Response:
    service.delete_shipment(session, service.get_shipment(session, shipment_id))
    return Response(status_code=204)


@router.get("/{shipment_id}/packages", response_model=list[PackageOut])
def list_shipment_packages(shipment_id: str, session: SessionDep) -> list[PackageOut]:
    shipment = service.get_shipment(session, shipment_id)
    return service.package_outs(service.list_shipment_packages(session, shipment))


@router.post("/{shipment_id}/load", response_model=ShipmentOut)
def load_shipment(shipment_id: str, session: SessionDep) -> ShipmentOut:
    shipment = service.load_shipment(session, service.get_shipment(session, shipment_id))
    return service.shipment_outs(session, [shipment])[0]


@router.post("/{shipment_id}/depart", response_model=ShipmentOut)
def depart_shipment(shipment_id: str, session: SessionDep) -> ShipmentOut:
    shipment = service.depart_shipment(session, service.get_shipment(session, shipment_id))
    return service.shipment_outs(session, [shipment])[0]


@router.post("/{shipment_id}/deliver", response_model=ShipmentOut)
def deliver_shipment(shipment_id: str, session: SessionDep) -> ShipmentOut:
    shipment = service.deliver_shipment(session, service.get_shipment(session, shipment_id))
    return service.shipment_outs(session, [shipment])[0]


@router.post("/{shipment_id}/refuse", response_model=ShipmentOut)
def refuse_shipment(shipment_id: str, session: SessionDep) -> ShipmentOut:
    shipment = service.refuse_shipment(session, service.get_shipment(session, shipment_id))
    return service.shipment_outs(session, [shipment])[0]


@router.post("/{shipment_id}/cancel", response_model=ShipmentOut)
def cancel_shipment(shipment_id: str, session: SessionDep) -> ShipmentOut:
    shipment = service.cancel_shipment(session, service.get_shipment(session, shipment_id))
    return service.shipment_outs(session, [shipment])[0]
