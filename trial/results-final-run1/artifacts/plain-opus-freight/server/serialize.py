"""Rows to JSON (camel case)."""

from __future__ import annotations

from typing import Any

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from server.models import Package, Shipment, Truck


def num(value: float) -> float | int:
    value = round(value, 6)
    return int(value) if float(value).is_integer() else value


def volume_m3(p: Package) -> float:
    return p.length_cm * p.width_cm * p.height_cm / 1_000_000


def truck_json(t: Truck) -> dict[str, Any]:
    return {
        "id": t.id,
        "plate": t.plate,
        "capacityKg": num(t.capacity_kg),
        "status": t.status,
        "shipmentCount": len(t.shipments),
    }


def shipment_json(s: Shipment) -> dict[str, Any]:
    pkgs = s.packages
    return {
        "id": s.id,
        "reference": s.reference,
        "origin": s.origin,
        "destination": s.destination,
        "priority": s.priority,
        "truckId": s.truck_id,
        "status": s.status,
        "packageCount": len(pkgs),
        "fragileCount": sum(1 for p in pkgs if p.fragile),
        "totalWeightKg": num(sum(p.weight_kg for p in pkgs)),
        "totalVolumeM3": num(sum(volume_m3(p) for p in pkgs)),
    }


def package_json(p: Package) -> dict[str, Any]:
    return {
        "id": p.id,
        "shipmentId": p.shipment_id,
        "label": p.label,
        "weightKg": num(p.weight_kg),
        "lengthCm": num(p.length_cm),
        "widthCm": num(p.width_cm),
        "heightCm": num(p.height_cm),
        "fragile": p.fragile,
        "volumeM3": num(volume_m3(p)),
    }


def next_seq(session: Session, model: type[Truck | Shipment | Package]) -> int:
    current = session.scalar(select(func.max(model.seq)))
    return (current or 0) + 1
