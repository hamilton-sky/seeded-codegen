"""Rules shared by typed and imported readings, and the JSON shapes."""

from __future__ import annotations

from collections.abc import Iterable
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from .db import Reading, Van
from .schemas import num, time_out


def order_problem(
    others: Iterable[tuple[str, int]], read_at: str, odometer: int
) -> str | None:
    """`others` are (read_at, odometer) of the van's other readings."""
    for at, odo in others:
        if at < read_at and odo > odometer:
            return (
                f"odometerKm {odometer} is lower than {odo} at an earlier reading "
                f"({time_out(at)})"
            )
        if at > read_at and odo < odometer:
            return (
                f"odometerKm {odometer} is higher than {odo} at a later reading "
                f"({time_out(at)})"
            )
    return None


def fuel_problem(van: Van, litres: float | None) -> str | None:
    if litres is None:
        return None
    if van.fuel == "electric":
        return f"van {van.plate} is electric and takes no litres"
    if van.tank_litres is not None and litres > van.tank_litres:
        return (
            f"litres {num(litres)} is more than the tank of van {van.plate} "
            f"({num(van.tank_litres)} l)"
        )
    return None


def reading_json(r: Reading) -> dict[str, Any]:
    return {
        "id": r.id,
        "vanId": r.van_id,
        "readAt": time_out(r.read_at),
        "odometerKm": r.odometer_km,
        "litres": num(r.litres),
        "cost": None if r.cost_cents is None else num(r.cost_cents / 100),
        "driver": r.driver,
    }


def van_stats(s: Session, van_ids: list[str] | None = None) -> dict[str, tuple[int, int, float, int]]:
    q = select(
        Reading.van_id,
        func.max(Reading.odometer_km),
        func.count(Reading.id),
        func.coalesce(func.sum(Reading.litres), 0.0),
        func.coalesce(func.sum(Reading.cost_cents), 0),
    ).group_by(Reading.van_id)
    if van_ids is not None:
        q = q.where(Reading.van_id.in_(van_ids))
    return {
        row[0]: (int(row[1] or 0), int(row[2]), float(row[3] or 0), int(row[4] or 0))
        for row in s.execute(q).all()
    }


def van_json(v: Van, stats: dict[str, tuple[int, int, float, int]]) -> dict[str, Any]:
    st = stats.get(v.id)
    return {
        "id": v.id,
        "plate": v.plate,
        "make": v.make,
        "fuel": v.fuel,
        "tankLitres": num(v.tank_litres),
        "odometerKm": st[0] if st else None,
        "readingCount": st[1] if st else 0,
        "litresTotal": num(round(st[2], 6)) if st else 0,
        "costTotal": num(st[3] / 100) if st else 0,
    }
