"""Turn rows into camel-case JSON, with the computed fields."""

from typing import Any

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from server.models import Package, Shipment, Truck

Json = dict[str, Any]


def _num(value: float) -> float | int:
    """Write whole numbers as integers (2, not 2.0)."""
    rounded = round(value, 6)
    return int(rounded) if rounded == int(rounded) else rounded


def volume_m3(p: Package) -> float:
    return p.length_cm * p.width_cm * p.height_cm / 1_000_000


def truck_json(db: Session, t: Truck) -> Json:
    count = db.scalar(select(func.count()).select_from(Shipment).where(Shipment.truck_id == t.id)) or 0
    return {
        "id": t.id,
        "plate": t.plate,
        "capacityKg": _num(t.capacity_kg),
        "status": t.status,
        "shipmentCount": int(count),
    }


def package_json(p: Package) -> Json:
    return {
        "id": p.id,
        "shipmentId": p.shipment_id,
        "label": p.label,
        "weightKg": _num(p.weight_kg),
        "lengthCm": _num(p.length_cm),
        "widthCm": _num(p.width_cm),
        "heightCm": _num(p.height_cm),
        "fragile": p.fragile,
        "volumeM3": _num(volume_m3(p)),
    }


def shipment_packages(db: Session, shipment_id: str) -> list[Package]:
    return list(db.scalars(select(Package).where(Package.shipment_id == shipment_id).order_by(Package.seq)))


def total_weight(db: Session, shipment_id: str) -> float:
    return sum(p.weight_kg for p in shipment_packages(db, shipment_id))


def shipment_json(db: Session, s: Shipment) -> Json:
    packages = shipment_packages(db, s.id)
    return {
        "id": s.id,
        "reference": s.reference,
        "origin": s.origin,
        "destination": s.destination,
        "priority": s.priority,
        "truckId": s.truck_id,
        "status": s.status,
        "packageCount": len(packages),
        "fragileCount": sum(1 for p in packages if p.fragile),
        "totalWeightKg": _num(sum(p.weight_kg for p in packages)),
        "totalVolumeM3": _num(sum(volume_m3(p) for p in packages)),
    }
