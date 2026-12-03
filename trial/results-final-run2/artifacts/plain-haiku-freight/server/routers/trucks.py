"""/trucks: the collection, one truck, its shipments, and the workshop moves."""

from fastapi import APIRouter, Response

from server import service
from server.deps import SessionDep
from server.schemas import ShipmentOut, TruckIn, TruckOut, TruckPatch
from server.statuses import TruckStatus

router = APIRouter(prefix="/trucks")


@router.get("", response_model=list[TruckOut])
def list_trucks(session: SessionDep, status: TruckStatus | None = None) -> list[TruckOut]:
    return service.truck_outs(session, service.list_trucks(session, status))


@router.post("", status_code=201, response_model=TruckOut)
def create_truck(body: TruckIn, session: SessionDep) -> TruckOut:
    truck = service.create_truck(session, body)
    return service.truck_outs(session, [truck])[0]


@router.get("/{truck_id}", response_model=TruckOut)
def get_truck(truck_id: str, session: SessionDep) -> TruckOut:
    return service.truck_outs(session, [service.get_truck(session, truck_id)])[0]


@router.patch("/{truck_id}", response_model=TruckOut)
def update_truck(truck_id: str, body: TruckPatch, session: SessionDep) -> TruckOut:
    truck = service.update_truck(session, service.get_truck(session, truck_id), body)
    return service.truck_outs(session, [truck])[0]


@router.delete("/{truck_id}", status_code=204)
def delete_truck(truck_id: str, session: SessionDep) -> Response:
    service.delete_truck(session, service.get_truck(session, truck_id))
    return Response(status_code=204)


@router.post("/{truck_id}/service", response_model=TruckOut)
def service_truck(truck_id: str, session: SessionDep) -> TruckOut:
    truck = service.service_truck(session, service.get_truck(session, truck_id))
    return service.truck_outs(session, [truck])[0]


@router.post("/{truck_id}/release", response_model=TruckOut)
def release_truck(truck_id: str, session: SessionDep) -> TruckOut:
    truck = service.release_truck(session, service.get_truck(session, truck_id))
    return service.truck_outs(session, [truck])[0]


@router.get("/{truck_id}/shipments", response_model=list[ShipmentOut])
def list_truck_shipments(truck_id: str, session: SessionDep) -> list[ShipmentOut]:
    truck = service.get_truck(session, truck_id)
    return service.shipment_outs(session, service.list_truck_shipments(session, truck))
