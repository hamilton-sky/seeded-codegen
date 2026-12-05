"""The rules a reading must keep with its van and the van's other readings."""

from __future__ import annotations

from datetime import datetime

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from .db import Reading, Van
from .models import num


def reading_problem(
    session: Session,
    van: Van,
    read_at: datetime,
    odometer_km: int,
    litres: float | None,
    exclude_id: str | None = None,
) -> str | None:
    """A message when the rules refuse the reading, else None."""
    if litres is not None:
        if van.fuel == "electric":
            return f"van {van.plate} is electric and takes no litres"
        if van.tank_litres is not None and litres > van.tank_litres:
            return (
                f"{num(litres)} litres is more than the tank of van {van.plate} "
                f"({num(van.tank_litres)} litres)"
            )
    others = [Reading.van_id == van.id]
    if exclude_id is not None:
        others.append(Reading.id != exclude_id)
    earlier = session.execute(
        select(func.max(Reading.odometer_km)).where(*others, Reading.read_at < read_at)
    ).scalar_one_or_none()
    if earlier is not None and odometer_km < earlier:
        return (
            f"odometer {odometer_km} km is lower than an earlier reading "
            f"of van {van.plate} ({earlier} km)"
        )
    later = session.execute(
        select(func.min(Reading.odometer_km)).where(*others, Reading.read_at > read_at)
    ).scalar_one_or_none()
    if later is not None and odometer_km > later:
        return (
            f"odometer {odometer_km} km is higher than a later reading "
            f"of van {van.plate} ({later} km)"
        )
    return None
