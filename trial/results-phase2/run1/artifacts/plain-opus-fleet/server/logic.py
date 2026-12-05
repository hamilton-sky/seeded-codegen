from datetime import UTC, datetime
from typing import Any

from fastapi import HTTPException, Request
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from server.models import Reading, Van
from server.schemas import ReadingIn


def session(request: Request) -> Session:
    return Session(request.app.state.engine, expire_on_commit=False)


def to_utc_naive(dt: datetime) -> datetime:
    return dt.astimezone(UTC).replace(tzinfo=None)


def fmt_time(dt: datetime) -> str:
    return dt.replace(tzinfo=UTC).isoformat().replace("+00:00", "Z")


def num(x: float) -> int | float:
    r = round(x, 3)
    return int(r) if r == int(r) else r


def van_json(s: Session, van: Van) -> dict[str, Any]:
    count, litres, cents = s.execute(
        select(func.count(Reading.id), func.sum(Reading.litres), func.sum(Reading.cost_cents)).where(
            Reading.van_id == van.id
        )
    ).one()
    latest = s.scalar(
        select(Reading.odometer_km)
        .where(Reading.van_id == van.id)
        .order_by(Reading.read_at.desc(), Reading.odometer_km.desc())
        .limit(1)
    )
    return {
        "id": van.id,
        "plate": van.plate,
        "make": van.make,
        "fuel": van.fuel,
        "tankLitres": None if van.tank_litres is None else num(van.tank_litres),
        "odometerKm": latest,
        "readingCount": int(count or 0),
        "litresTotal": num(float(litres or 0)),
        "costTotal": num((cents or 0) / 100),
    }


def reading_json(r: Reading) -> dict[str, Any]:
    return {
        "id": r.id,
        "vanId": r.van_id,
        "readAt": fmt_time(r.read_at),
        "odometerKm": r.odometer_km,
        "litres": None if r.litres is None else num(r.litres),
        "cost": None if r.cost_cents is None else num(r.cost_cents / 100),
        "driver": r.driver,
    }


def reading_input_dict(r: Reading) -> dict[str, Any]:
    d = reading_json(r)
    del d["id"]
    return d


def check_reading(s: Session, data: ReadingIn, exclude_id: str | None) -> tuple[Van, datetime]:
    """Checks a reading against the rules; raises 400 for an unknown van and 409 for a refusal."""
    van = s.get(Van, data.vanId)
    if van is None:
        raise HTTPException(400, f"unknown van: {data.vanId}")
    if data.litres is not None:
        if van.fuel == "electric":
            raise HTTPException(409, f"van {van.plate} is electric and takes no litres")
        if van.tank_litres is not None and data.litres > van.tank_litres + 1e-9:
            raise HTTPException(
                409, f"{num(data.litres)} litres is more than the tank of van {van.plate} ({num(van.tank_litres)} l)"
            )
    t = to_utc_naive(data.readAt)
    base = select(Reading).where(Reading.van_id == van.id)
    if exclude_id is not None:
        base = base.where(Reading.id != exclude_id)
    earlier = s.scalars(
        base.where(Reading.read_at < t, Reading.odometer_km > data.odometerKm).order_by(Reading.read_at).limit(1)
    ).first()
    if earlier is not None:
        raise HTTPException(
            409,
            f"odometer {data.odometerKm} km is lower than the earlier reading of {earlier.odometer_km} km "
            f"at {fmt_time(earlier.read_at)}",
        )
    later = s.scalars(
        base.where(Reading.read_at > t, Reading.odometer_km < data.odometerKm).order_by(Reading.read_at).limit(1)
    ).first()
    if later is not None:
        raise HTTPException(
            409,
            f"odometer {data.odometerKm} km is higher than the later reading of {later.odometer_km} km "
            f"at {fmt_time(later.read_at)}",
        )
    return van, t


def apply_reading(r: Reading, data: ReadingIn, t: datetime) -> None:
    r.van_id = data.vanId
    r.read_at = t
    r.odometer_km = data.odometerKm
    r.litres = data.litres
    r.cost_cents = None if data.cost is None else int(round(data.cost * 100))
    r.driver = data.driver
