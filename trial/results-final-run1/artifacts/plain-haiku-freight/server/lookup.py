"""Finding rows by id (404 when unknown) and the session type the routers share."""

from __future__ import annotations

from typing import Annotated

from fastapi import Depends
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from server.db import get_session
from server.errors import not_found
from server.tables import PackageRow, ShipmentRow, TruckRow

SessionDep = Annotated[Session, Depends(get_session)]


def find_truck(session: Session, truck_id: str) -> TruckRow:
    truck = session.get(TruckRow, truck_id)
    if truck is None:
        raise not_found("no such truck")
    return truck


def find_shipment(session: Session, shipment_id: str) -> ShipmentRow:
    shipment = session.get(ShipmentRow, shipment_id)
    if shipment is None:
        raise not_found("no such shipment")
    return shipment


def find_package(session: Session, package_id: str) -> PackageRow:
    package = session.get(PackageRow, package_id)
    if package is None:
        raise not_found("no such package")
    return package


def package_count(session: Session, shipment_id: str) -> int:
    return int(
        session.scalar(
            select(func.count()).select_from(PackageRow).where(PackageRow.shipment_id == shipment_id)
        )
        or 0
    )
