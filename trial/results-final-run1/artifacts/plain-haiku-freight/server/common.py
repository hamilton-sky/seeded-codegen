"""Shared row serialisers and the derived totals (counts, weights, volumes)."""

from __future__ import annotations

from collections import defaultdict
from dataclasses import dataclass
from typing import Any

from sqlalchemy import func, literal_column, select
from sqlalchemy.orm import Session

from server.tables import PackageRow, ShipmentRow, TruckRow

TRUCK_AVAILABLE = "available"
TRUCK_ON_ROUTE = "on-route"
TRUCK_MAINTENANCE = "maintenance"

PLANNED = "planned"
LOADING = "loading"
IN_TRANSIT = "in-transit"
DELIVERED = "delivered"
REFUSED = "refused"
CANCELLED = "cancelled"

PRIORITIES = ("standard", "express")
TRUCK_STATUSES = (TRUCK_AVAILABLE, TRUCK_ON_ROUTE, TRUCK_MAINTENANCE)
SHIPMENT_STATUSES = (PLANNED, LOADING, IN_TRANSIT, DELIVERED, REFUSED, CANCELLED)

ORDER = literal_column("rowid")  # insertion order for stable paging


def volume_m3(length_cm: float, width_cm: float, height_cm: float) -> float:
    return length_cm * width_cm * height_cm / 1_000_000


@dataclass
class Totals:
    package_count: int = 0
    fragile_count: int = 0
    weight_kg: float = 0.0
    volume_m3: float = 0.0


def package_totals(session: Session, shipment_ids: list[str]) -> dict[str, Totals]:
    totals: dict[str, Totals] = defaultdict(Totals)
    if not shipment_ids:
        return totals
    rows = session.scalars(select(PackageRow).where(PackageRow.shipment_id.in_(shipment_ids)))
    for pkg in rows:
        t = totals[pkg.shipment_id]
        t.package_count += 1
        t.fragile_count += 1 if pkg.fragile else 0
        t.weight_kg += pkg.weight_kg
        t.volume_m3 += volume_m3(pkg.length_cm, pkg.width_cm, pkg.height_cm)
    return totals


def shipment_counts(session: Session, truck_ids: list[str]) -> dict[str, int]:
    if not truck_ids:
        return {}
    rows = session.execute(
        select(ShipmentRow.truck_id, func.count())
        .where(ShipmentRow.truck_id.in_(truck_ids))
        .group_by(ShipmentRow.truck_id)
    ).all()
    return {str(truck_id): int(count) for truck_id, count in rows}


def truck_out(truck: TruckRow, shipment_count: int) -> dict[str, Any]:
    return {
        "id": truck.id,
        "plate": truck.plate,
        "capacityKg": truck.capacity_kg,
        "status": truck.status,
        "shipmentCount": shipment_count,
    }


def shipment_out(shipment: ShipmentRow, totals: Totals) -> dict[str, Any]:
    return {
        "id": shipment.id,
        "reference": shipment.reference,
        "origin": shipment.origin,
        "destination": shipment.destination,
        "priority": shipment.priority,
        "truckId": shipment.truck_id,
        "status": shipment.status,
        "packageCount": totals.package_count,
        "fragileCount": totals.fragile_count,
        "totalWeightKg": round(totals.weight_kg, 6),
        "totalVolumeM3": round(totals.volume_m3, 9),
    }


def package_out(pkg: PackageRow) -> dict[str, Any]:
    return {
        "id": pkg.id,
        "shipmentId": pkg.shipment_id,
        "label": pkg.label,
        "weightKg": pkg.weight_kg,
        "lengthCm": pkg.length_cm,
        "widthCm": pkg.width_cm,
        "heightCm": pkg.height_cm,
        "fragile": pkg.fragile,
        "volumeM3": round(volume_m3(pkg.length_cm, pkg.width_cm, pkg.height_cm), 9),
    }


def shipment_view(session: Session, shipment: ShipmentRow) -> dict[str, Any]:
    return shipment_out(shipment, package_totals(session, [shipment.id])[shipment.id])


def truck_view(session: Session, truck: TruckRow) -> dict[str, Any]:
    return truck_out(truck, shipment_counts(session, [truck.id]).get(truck.id, 0))
