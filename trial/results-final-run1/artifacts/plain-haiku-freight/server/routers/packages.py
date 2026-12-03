"""/packages: the parcels of a shipment, and a shipment's package list."""

from __future__ import annotations

from typing import Annotated, Any

from fastapi import APIRouter, Query, Response
from sqlalchemy import select

from server.common import LOADING, ORDER, PLANNED, package_out
from server.errors import bad_request, conflict
from server.lookup import SessionDep, find_package, find_shipment
from server.schemas import PackageIn, PackagePatch, given
from server.tables import PackageRow, ShipmentRow

router = APIRouter()

OPEN_FOR_PACKAGES = (PLANNED, LOADING)


def _require_open(shipment: ShipmentRow) -> None:
    if shipment.status not in OPEN_FOR_PACKAGES:
        raise conflict("packages can only change while the shipment is planned or loading")


@router.get("/packages")
async def list_packages(
    session: SessionDep,
    shipment_id: Annotated[str | None, Query(alias="shipmentId")] = None,
    fragile: bool | None = None,
) -> list[dict[str, Any]]:
    stmt = select(PackageRow).order_by(ORDER)
    if shipment_id is not None:
        stmt = stmt.where(PackageRow.shipment_id == shipment_id)
    if fragile is not None:
        stmt = stmt.where(PackageRow.fragile == fragile)
    return [package_out(p) for p in session.scalars(stmt)]


@router.post("/packages", status_code=201)
async def create_package(body: PackageIn, session: SessionDep) -> dict[str, Any]:
    shipment = session.get(ShipmentRow, body.shipment_id)
    if shipment is None:
        raise bad_request("no such shipment")
    _require_open(shipment)
    pkg = PackageRow(
        shipment_id=shipment.id,
        label=body.label,
        weight_kg=body.weight_kg,
        length_cm=body.length_cm,
        width_cm=body.width_cm,
        height_cm=body.height_cm,
        fragile=bool(body.fragile),
    )
    session.add(pkg)
    session.commit()
    return package_out(pkg)


@router.get("/packages/{package_id}")
async def get_package(package_id: str, session: SessionDep) -> dict[str, Any]:
    return package_out(find_package(session, package_id))


@router.patch("/packages/{package_id}")
async def update_package(
    package_id: str, body: PackagePatch, session: SessionDep
) -> dict[str, Any]:
    pkg = find_package(session, package_id)
    _require_open(find_shipment(session, pkg.shipment_id))
    changes = given(body)
    if "shipment_id" in changes and changes["shipment_id"] != pkg.shipment_id:
        raise conflict("a package cannot move to another shipment")
    for name in ("label", "weight_kg", "length_cm", "width_cm", "height_cm", "fragile"):
        if name in changes and changes[name] is None:
            raise bad_request(f"{name} cannot be empty")
    for name in ("label", "weight_kg", "length_cm", "width_cm", "height_cm", "fragile"):
        if name in changes:
            setattr(pkg, name, changes[name])
    session.commit()
    return package_out(pkg)


@router.delete("/packages/{package_id}", status_code=204)
async def delete_package(package_id: str, session: SessionDep) -> Response:
    pkg = find_package(session, package_id)
    _require_open(find_shipment(session, pkg.shipment_id))
    session.delete(pkg)
    session.commit()
    return Response(status_code=204)


@router.get("/shipments/{shipment_id}/packages")
async def list_shipment_packages(shipment_id: str, session: SessionDep) -> list[dict[str, Any]]:
    shipment = find_shipment(session, shipment_id)
    stmt = (
        select(PackageRow)
        .where(PackageRow.shipment_id == shipment.id)
        .order_by(ORDER)
    )
    return [package_out(p) for p in session.scalars(stmt)]
