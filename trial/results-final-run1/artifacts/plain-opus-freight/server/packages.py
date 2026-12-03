"""/packages"""

from __future__ import annotations

from typing import Any, Literal

from fastapi import APIRouter, Depends, Query, Response
from sqlalchemy import select
from sqlalchemy.orm import Session

from server.db import get_session
from server.errors import bad_request, conflict, not_found
from server.models import Package, Shipment
from server.schemas import PackageCreate, PackageUpdate, changes
from server.serialize import next_seq, package_json

router = APIRouter()

OPEN = ("planned", "loading")


def _load(session: Session, package_id: str) -> Package:
    package = session.get(Package, package_id)
    if package is None:
        raise not_found(f"package {package_id} not found")
    return package


def _open_shipment(session: Session, shipment_id: str) -> Shipment:
    shipment = session.get(Shipment, shipment_id)
    if shipment is None:
        raise bad_request(f"shipment {shipment_id} does not exist")
    _check_open(shipment)
    return shipment


def _check_open(shipment: Shipment) -> None:
    if shipment.status not in OPEN:
        raise conflict(f"packages of a shipment that is {shipment.status} cannot change")


@router.get("")
def list_packages(
    shipment_id: str | None = Query(None, alias="shipmentId"),
    fragile: Literal["true", "false"] | None = None,
    session: Session = Depends(get_session),
) -> list[dict[str, Any]]:
    query = select(Package).order_by(Package.seq)
    if shipment_id is not None:
        query = query.where(Package.shipment_id == shipment_id)
    if fragile is not None:
        query = query.where(Package.fragile == (fragile == "true"))
    return [package_json(p) for p in session.scalars(query)]


@router.post("", status_code=201)
def create_package(body: PackageCreate, session: Session = Depends(get_session)) -> dict[str, Any]:
    shipment = _open_shipment(session, body.shipment_id)
    package = Package(
        seq=next_seq(session, Package),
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
    return package_json(package)


@router.get("/{package_id}")
def get_package(package_id: str, session: Session = Depends(get_session)) -> dict[str, Any]:
    return package_json(_load(session, package_id))


@router.patch("/{package_id}")
def update_package(
    package_id: str, body: PackageUpdate, session: Session = Depends(get_session)
) -> dict[str, Any]:
    package = _load(session, package_id)
    data = changes(body)
    target = data.get("shipment_id")
    if isinstance(target, str) and target != package.shipment_id:
        if session.get(Shipment, target) is None:
            raise bad_request(f"shipment {target} does not exist")
        _check_open(package.shipment)
        _open_shipment(session, target)
    else:
        _check_open(package.shipment)
    for key, value in data.items():
        setattr(package, key, value)
    session.commit()
    session.refresh(package)
    return package_json(package)


@router.delete("/{package_id}", status_code=204)
def delete_package(package_id: str, session: Session = Depends(get_session)) -> Response:
    package = _load(session, package_id)
    _check_open(package.shipment)
    session.delete(package)
    session.commit()
    return Response(status_code=204)
