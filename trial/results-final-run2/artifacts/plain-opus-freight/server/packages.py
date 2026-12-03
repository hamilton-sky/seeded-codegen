"""/packages: what a shipment is made of."""

from typing import Annotated

from fastapi import APIRouter, Depends, Query, Response
from sqlalchemy import select
from sqlalchemy.orm import Session

from server.db import get_session, next_seq
from server.errors import bad_request, conflict, not_found
from server.models import EDITABLE_SHIPMENT_STATUSES, Package, Shipment
from server.schemas import PackageCreate, PackageUpdate
from server.serialize import Json, package_json

router = APIRouter()
DB = Annotated[Session, Depends(get_session)]


def get_package(db: Session, package_id: str) -> Package:
    package = db.get(Package, package_id)
    if package is None:
        raise not_found(f"Package {package_id} not found")
    return package


def _shipment_for_package(db: Session, shipment_id: str) -> Shipment:
    shipment = db.get(Shipment, shipment_id)
    if shipment is None:
        raise bad_request(f"shipmentId: unknown shipment {shipment_id}")
    return shipment


def _require_editable(shipment: Shipment) -> None:
    if shipment.status not in EDITABLE_SHIPMENT_STATUSES:
        raise conflict(
            f"Packages can only change while the shipment is planned or loading (it is {shipment.status})"
        )


@router.get("")
def list_packages(
    db: DB,
    shipment_id: str | None = Query(default=None, alias="shipmentId"),
    fragile: str | None = Query(default=None),
) -> list[Json]:
    stmt = select(Package).order_by(Package.seq)
    if shipment_id is not None:
        stmt = stmt.where(Package.shipment_id == shipment_id)
    if fragile is not None:
        if fragile not in ("true", "false"):
            raise bad_request("fragile: must be true or false")
        stmt = stmt.where(Package.fragile == (fragile == "true"))
    return [package_json(p) for p in db.scalars(stmt)]


@router.post("", status_code=201)
def create_package(body: PackageCreate, db: DB) -> Json:
    shipment = _shipment_for_package(db, body.shipment_id)
    _require_editable(shipment)
    package = Package(
        seq=next_seq(db, Package),
        shipment_id=shipment.id,
        label=body.label,
        weight_kg=body.weight_kg,
        length_cm=body.length_cm,
        width_cm=body.width_cm,
        height_cm=body.height_cm,
        fragile=body.fragile,
    )
    db.add(package)
    db.commit()
    return package_json(package)


@router.get("/{package_id}")
def read_package(package_id: str, db: DB) -> Json:
    return package_json(get_package(db, package_id))


@router.patch("/{package_id}")
def update_package(package_id: str, body: PackageUpdate, db: DB) -> Json:
    package = get_package(db, package_id)
    body.reject_nulls()
    current = db.get(Shipment, package.shipment_id)
    target = current
    if body.shipment_id is not None and body.shipment_id != package.shipment_id:
        target = _shipment_for_package(db, body.shipment_id)
    if current is not None:
        _require_editable(current)
    if target is not None and target is not current:
        _require_editable(target)
        package.shipment_id = target.id
    if body.label is not None:
        package.label = body.label
    if body.weight_kg is not None:
        package.weight_kg = body.weight_kg
    if body.length_cm is not None:
        package.length_cm = body.length_cm
    if body.width_cm is not None:
        package.width_cm = body.width_cm
    if body.height_cm is not None:
        package.height_cm = body.height_cm
    if body.fragile is not None:
        package.fragile = body.fragile
    db.commit()
    return package_json(package)


@router.delete("/{package_id}", status_code=204)
def delete_package(package_id: str, db: DB) -> Response:
    package = get_package(db, package_id)
    shipment = db.get(Shipment, package.shipment_id)
    if shipment is not None:
        _require_editable(shipment)
    db.delete(package)
    db.commit()
    return Response(status_code=204)
