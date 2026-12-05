from __future__ import annotations

import json
from collections.abc import AsyncIterator
from typing import Any

from fastapi import Request
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from .db import Reading
from .errors import bad


async def get_session(request: Request) -> AsyncIterator[Session]:
    # Async so that every use of the (possibly shared, in-memory) connection
    # happens on the event loop, one request body at a time.
    factory = request.app.state.session_factory
    with factory() as session:
        yield session


async def json_object(request: Request) -> dict[str, Any]:
    raw = await request.body()
    try:
        data = json.loads(raw or b"null")
    except ValueError as exc:
        raise bad("the body is not valid JSON") from exc
    if not isinstance(data, dict):
        raise bad("the body must be a JSON object")
    return data


def van_stats(
    session: Session, van_ids: list[str]
) -> dict[str, tuple[int | None, int, float | None, int | None]]:
    """Latest odometer, reading count, litres and cost (cents) per van."""
    result: dict[str, tuple[int | None, int, float | None, int | None]] = {
        v: (None, 0, None, None) for v in van_ids
    }
    if not van_ids:
        return result
    rows = session.execute(
        select(
            Reading.van_id,
            func.count(Reading.id),
            func.sum(Reading.litres),
            func.sum(Reading.cost_cents),
            func.max(Reading.odometer_km),
        )
        .where(Reading.van_id.in_(van_ids))
        .group_by(Reading.van_id)
    ).all()
    for van_id, count, litres, cents, _max in rows:
        latest = session.execute(
            select(Reading.odometer_km)
            .where(Reading.van_id == van_id)
            .order_by(Reading.read_at.desc(), Reading.odometer_km.desc())
            .limit(1)
        ).scalar_one_or_none()
        result[van_id] = (latest, int(count), litres, cents)
    return result
