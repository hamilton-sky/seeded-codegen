"""The rules of the dispatch desk, and the answers built from the rows."""

import uuid
from collections import defaultdict
from collections.abc import Sequence
from typing import Any

from sqlalchemy import delete, func, literal_column, select
from sqlalchemy.orm import Session
from sqlalchemy.sql.elements import ColumnElement

from server.errors import bad_request, conflict, not_found
from server.schemas import (
    PackageIn,
    PackageOut,
    PackagePatch,
    ShipmentIn,
    ShipmentOut,
    ShipmentPatch,
    TruckIn,
    TruckOut,
    TruckPatch,
)
from server.statuses import ShipmentStatus, TruckStatus
from server.tables import PackageRow, ShipmentRow, TruckRow

ROWID = literal_column("rowid")
DEFAULT_PRIORITY = "standard"


def new_id() -> str:
    return str(uuid.uuid4())


def package_volume(package: PackageRow) -> float:
    return round(package.length_cm * package.width_cm * package.height_cm / 1_000_000, 6)


def _reject_empty(changes: dict[str, Any], names: Sequence[str]) -> None:
    for name in names:
        if name in changes and changes[name] is None:
            raise bad_request(f"{name} cannot be empty")


# ---------------------------------------------------------------- trucks


def list_trucks(session: Session, status: TruckStatus | None) -> list[TruckRow]:
    stmt = select(TruckRow).order_by(ROWID)
    if status is not None:
        stmt = stmt.where(TruckRow.status == status.value)
    return list(session.scalars(stmt))


def get_truck(session: Session, truck_id: str) -> TruckRow:
    truck = session.get(TruckRow, truck_id)
    if truck is None:
        raise not_found("Truck not found")
    return truck


def truck_outs(session: Session, trucks: Sequence[TruckRow]) -> list[TruckOut]:
    counts: dict[str, int] = defaultdict(int)
    ids = [truck.id for truck in trucks]
    if ids:
        for truck_id in session.scalars(select(ShipmentRow.truck_id).where(ShipmentRow.truck_id.in_(ids))):
            counts[truck_id] += 1
    return [
        TruckOut(
            id=truck.id,
            plate=truck.plate,
            capacity_kg=truck.capacity_kg,
            status=truck.status,
            shipment_count=counts[truck.id],
        )
        for truck in trucks
    ]


def list_truck_shipments(session: Session, truck: TruckRow) -> list[ShipmentRow]:
    stmt = select(ShipmentRow).where(ShipmentRow.truck_id == truck.id).order_by(ROWID)
    return list(session.scalars(stmt))


def _plate_taken(session: Session, plate: str, own_id: str | None) -> bool:
    return any(found != own_id for found in session.scalars(select(TruckRow.id).where(TruckRow.plate == plate)))


def create_truck(session: Session, body: TruckIn) -> TruckRow:
    if _plate_taken(session, body.plate, None):
        raise conflict("That plate is already taken")
    truck = TruckRow(
        id=new_id(),
        plate=body.plate,
        capacity_kg=body.capacity_kg,
        status=TruckStatus.AVAILABLE.value,
    )
    session.add(truck)
    session.commit()
    return truck


def update_truck(session: Session, truck: TruckRow, body: TruckPatch) -> TruckRow:
    changes = body.model_dump(exclude_unset=True)
    _reject_empty(changes, ("plate", "capacity_kg"))
    if "plate" in changes:
        if _plate_taken(session, changes["plate"], truck.id):
            raise conflict("That plate is already taken")
        truck.plate = changes["plate"]
    if "capacity_kg" in changes:
        truck.capacity_kg = changes["capacity_kg"]
    session.commit()
    return truck


def delete_truck(session: Session, truck: TruckRow) -> None:
    has_shipments = session.scalars(select(ShipmentRow.id).where(ShipmentRow.truck_id == truck.id).limit(1)).first()
    if has_shipments is not None:
        raise conflict("A truck that has shipments cannot be removed")
    session.delete(truck)
    session.commit()


def service_truck(session: Session, truck: TruckRow) -> TruckRow:
    if truck.status != TruckStatus.AVAILABLE.value:
        raise conflict("Only a free truck can go to the workshop")
    truck.status = TruckStatus.MAINTENANCE.value
    session.commit()
    return truck


def release_truck(session: Session, truck: TruckRow) -> TruckRow:
    if truck.status != TruckStatus.MAINTENANCE.value:
        raise conflict("Only a truck in the workshop can be released")
    truck.status = TruckStatus.AVAILABLE.value
    session.commit()
    return truck


# ---------------------------------------------------------------- shipments


def list_shipments(
    session: Session,
    status: ShipmentStatus | None,
    priority: str | None,
    destination: str | None,
    truck_id: str | None,
    limit: int,
    offset: int,
) -> tuple[list[ShipmentRow], int]:
    conditions: list[ColumnElement[bool]] = []
    if status is not None:
        conditions.append(ShipmentRow.status == status.value)
    if priority is not None:
        conditions.append(ShipmentRow.priority == priority)
    if destination is not None:
        conditions.append(ShipmentRow.destination == destination)
    if truck_id is not None:
        conditions.append(ShipmentRow.truck_id == truck_id)
    total = int(session.scalar(select(func.count()).select_from(ShipmentRow).where(*conditions)) or 0)
    stmt = select(ShipmentRow).where(*conditions).order_by(ROWID).offset(offset).limit(limit)
    return list(session.scalars(stmt)), total


def get_shipment(session: Session, shipment_id: str) -> ShipmentRow:
    shipment = session.get(ShipmentRow, shipment_id)
    if shipment is None:
        raise not_found("Shipment not found")
    return shipment


def shipment_outs(session: Session, shipments: Sequence[ShipmentRow]) -> list[ShipmentOut]:
    packages: dict[str, list[PackageRow]] = defaultdict(list)
    ids = [shipment.id for shipment in shipments]
    if ids:
        for package in session.scalars(select(PackageRow).where(PackageRow.shipment_id.in_(ids))):
            packages[package.shipment_id].append(package)
    return [_shipment_out(shipment, packages[shipment.id]) for shipment in shipments]


def _shipment_out(shipment: ShipmentRow, packages: list[PackageRow]) -> ShipmentOut:
    return ShipmentOut(
        id=shipment.id,
        reference=shipment.reference,
        origin=shipment.origin,
        destination=shipment.destination,
        priority=shipment.priority,
        truck_id=shipment.truck_id,
        status=shipment.status,
        package_count=len(packages),
        fragile_count=sum(1 for package in packages if package.fragile),
        total_weight_kg=sum((package.weight_kg for package in packages), 0.0),
        total_volume_m3=round(sum((package_volume(package) for package in packages), 0.0), 6),
    )


def _reference_taken(session: Session, reference: str, own_id: str | None) -> bool:
    found = session.scalars(select(ShipmentRow.id).where(ShipmentRow.reference == reference))
    return any(item != own_id for item in found)


def _truck_for_shipment(session: Session, truck_id: str) -> TruckRow:
    truck = session.get(TruckRow, truck_id)
    if truck is None:
        raise bad_request("Unknown truck")
    if truck.status == TruckStatus.MAINTENANCE.value:
        raise conflict("That truck is in the workshop and cannot take new shipments")
    return truck


def _shipment_truck(session: Session, shipment: ShipmentRow) -> TruckRow:
    truck = session.get(TruckRow, shipment.truck_id)
    if truck is None:
        raise not_found("Truck not found")
    return truck


def create_shipment(session: Session, body: ShipmentIn) -> ShipmentRow:
    if _reference_taken(session, body.reference, None):
        raise conflict("That reference is already used")
    _truck_for_shipment(session, body.truck_id)
    shipment = ShipmentRow(
        id=new_id(),
        reference=body.reference,
        origin=body.origin,
        destination=body.destination,
        priority=body.priority or DEFAULT_PRIORITY,
        truck_id=body.truck_id,
        status=ShipmentStatus.PLANNED.value,
    )
    session.add(shipment)
    session.commit()
    return shipment


def update_shipment(session: Session, shipment: ShipmentRow, body: ShipmentPatch) -> ShipmentRow:
    if shipment.status not in (ShipmentStatus.PLANNED.value, ShipmentStatus.LOADING.value):
        raise conflict("Only a planned or loading shipment can be changed")
    changes = body.model_dump(exclude_unset=True)
    _reject_empty(changes, ("reference", "origin", "destination", "truck_id"))
    if "priority" in changes and changes["priority"] is None:
        changes["priority"] = DEFAULT_PRIORITY
    if "reference" in changes and _reference_taken(session, changes["reference"], shipment.id):
        raise conflict("That reference is already used")
    if "truck_id" in changes and changes["truck_id"] != shipment.truck_id:
        _truck_for_shipment(session, changes["truck_id"])
    if "reference" in changes:
        shipment.reference = changes["reference"]
    if "origin" in changes:
        shipment.origin = changes["origin"]
    if "destination" in changes:
        shipment.destination = changes["destination"]
    if "priority" in changes:
        shipment.priority = changes["priority"]
    if "truck_id" in changes:
        shipment.truck_id = changes["truck_id"]
    session.commit()
    return shipment


def delete_shipment(session: Session, shipment: ShipmentRow) -> None:
    if shipment.status == ShipmentStatus.IN_TRANSIT.value:
        raise conflict("A shipment on the road cannot be removed")
    session.execute(delete(PackageRow).where(PackageRow.shipment_id == shipment.id))
    session.delete(shipment)
    session.commit()


def _package_rows(session: Session, shipment_id: str) -> list[PackageRow]:
    return list(session.scalars(select(PackageRow).where(PackageRow.shipment_id == shipment_id).order_by(ROWID)))


def load_shipment(session: Session, shipment: ShipmentRow) -> ShipmentRow:
    if shipment.status != ShipmentStatus.PLANNED.value:
        raise conflict("Only a planned shipment can start loading")
    if not _package_rows(session, shipment.id):
        raise conflict("A shipment needs at least one package to start loading")
    shipment.status = ShipmentStatus.LOADING.value
    session.commit()
    return shipment


def depart_shipment(session: Session, shipment: ShipmentRow) -> ShipmentRow:
    if shipment.status != ShipmentStatus.LOADING.value:
        raise conflict("Only a loading shipment can leave")
    packages = _package_rows(session, shipment.id)
    if not packages:
        raise conflict("A shipment needs at least one package to leave")
    truck = _shipment_truck(session, shipment)
    if truck.status != TruckStatus.AVAILABLE.value:
        raise conflict("The truck is not free")
    total_weight = sum((package.weight_kg for package in packages), 0.0)
    if total_weight > truck.capacity_kg:
        raise conflict("The packages weigh more than the truck can carry")
    shipment.status = ShipmentStatus.IN_TRANSIT.value
    truck.status = TruckStatus.ON_ROUTE.value
    session.commit()
    return shipment


def _finish_trip(session: Session, shipment: ShipmentRow, outcome: ShipmentStatus) -> ShipmentRow:
    if shipment.status != ShipmentStatus.IN_TRANSIT.value:
        raise conflict("Only a shipment on the road can be delivered or refused")
    truck = _shipment_truck(session, shipment)
    shipment.status = outcome.value
    truck.status = TruckStatus.AVAILABLE.value
    session.commit()
    return shipment


def deliver_shipment(session: Session, shipment: ShipmentRow) -> ShipmentRow:
    return _finish_trip(session, shipment, ShipmentStatus.DELIVERED)


def refuse_shipment(session: Session, shipment: ShipmentRow) -> ShipmentRow:
    return _finish_trip(session, shipment, ShipmentStatus.REFUSED)


def cancel_shipment(session: Session, shipment: ShipmentRow) -> ShipmentRow:
    if shipment.status not in (ShipmentStatus.PLANNED.value, ShipmentStatus.LOADING.value):
        raise conflict("Only a shipment that has not left can be cancelled")
    shipment.status = ShipmentStatus.CANCELLED.value
    session.commit()
    return shipment


# ---------------------------------------------------------------- packages


def list_packages(session: Session, shipment_id: str | None, fragile: bool | None) -> list[PackageRow]:
    stmt = select(PackageRow).order_by(ROWID)
    if shipment_id is not None:
        stmt = stmt.where(PackageRow.shipment_id == shipment_id)
    if fragile is not None:
        stmt = stmt.where(PackageRow.fragile == fragile)
    return list(session.scalars(stmt))


def list_shipment_packages(session: Session, shipment: ShipmentRow) -> list[PackageRow]:
    return _package_rows(session, shipment.id)


def package_outs(packages: Sequence[PackageRow]) -> list[PackageOut]:
    return [
        PackageOut(
            id=package.id,
            shipment_id=package.shipment_id,
            label=package.label,
            weight_kg=package.weight_kg,
            length_cm=package.length_cm,
            width_cm=package.width_cm,
            height_cm=package.height_cm,
            fragile=package.fragile,
            volume_m3=package_volume(package),
        )
        for package in packages
    ]


def get_package(session: Session, package_id: str) -> PackageRow:
    package = session.get(PackageRow, package_id)
    if package is None:
        raise not_found("Package not found")
    return package


def _editable_shipment(session: Session, shipment_id: str) -> ShipmentRow:
    shipment = session.get(ShipmentRow, shipment_id)
    if shipment is None:
        raise not_found("Shipment not found")
    if shipment.status not in (ShipmentStatus.PLANNED.value, ShipmentStatus.LOADING.value):
        raise conflict("Packages can only change while their shipment is planned or loading")
    return shipment


def create_package(session: Session, body: PackageIn) -> PackageRow:
    shipment = session.get(ShipmentRow, body.shipment_id)
    if shipment is None:
        raise bad_request("Unknown shipment")
    _editable_shipment(session, shipment.id)
    package = PackageRow(
        id=new_id(),
        shipment_id=shipment.id,
        label=body.label,
        weight_kg=body.weight_kg,
        length_cm=body.length_cm,
        width_cm=body.width_cm,
        height_cm=body.height_cm,
        fragile=body.fragile,
    )
    session.add(package)
    session.commit()
    return package


def update_package(session: Session, package: PackageRow, body: PackagePatch) -> PackageRow:
    _editable_shipment(session, package.shipment_id)
    changes = body.model_dump(exclude_unset=True)
    _reject_empty(changes, ("label", "weight_kg", "length_cm", "width_cm", "height_cm", "fragile"))
    if "label" in changes:
        package.label = changes["label"]
    if "weight_kg" in changes:
        package.weight_kg = changes["weight_kg"]
    if "length_cm" in changes:
        package.length_cm = changes["length_cm"]
    if "width_cm" in changes:
        package.width_cm = changes["width_cm"]
    if "height_cm" in changes:
        package.height_cm = changes["height_cm"]
    if "fragile" in changes:
        package.fragile = changes["fragile"]
    session.commit()
    return package


def delete_package(session: Session, package: PackageRow) -> None:
    _editable_shipment(session, package.shipment_id)
    session.delete(package)
    session.commit()
