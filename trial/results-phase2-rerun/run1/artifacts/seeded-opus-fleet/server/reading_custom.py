"""Hand-written rules for Reading: the hooks the generated router calls.

- The van must exist: else 400.
- A reading is never taken in the future: else 400.
- Litres only for a van with a tank, and never more than its tank: else 409.
- The odometer only goes up: no earlier reading of the van is higher, no later one lower: else 409.
  The check reads through ctx.db, so readings an import inserted earlier in the same file count too.
"""

from datetime import UTC, datetime

import sqlalchemy as sa

from server.hooks import Change, HookContext
from server.http import HttpError
from server.models.reading import CreateReading, Reading, UpdateReading
from server.tables.reading import readings
from server.tables.van import vans


def _num(value: float) -> str:
    """A number as a person reads it: 80, not 80.0."""
    return str(int(value)) if float(value).is_integer() else str(value)


def _check(
    ctx: HookContext, van_id: str, read_at: str, odometer: int, litres: float | None, own_id: str | None
) -> None:
    van = ctx.db.execute(sa.select(vans).where(vans.c.id == van_id)).first()
    if van is None:
        raise HttpError(400, "Choose a van that exists")

    when = datetime.fromisoformat(read_at)
    if when.tzinfo is None:
        when = when.replace(tzinfo=UTC)
    if when > datetime.now(UTC):
        raise HttpError(400, "Taken at can't be in the future")

    if litres is not None:
        if van.fuel == "electric" or van.tank_litres is None:
            raise HttpError(409, "An electric van takes no fuel: leave Litres empty")
        if litres > van.tank_litres:
            raise HttpError(409, f"Litres can be at most the van's tank of {_num(van.tank_litres)} litres")

    same_van = [readings.c.van_id == van_id]
    if own_id is not None:
        same_van.append(readings.c.id != own_id)
    before = ctx.db.execute(
        sa.select(sa.func.max(readings.c.odometer_km)).where(*same_van, readings.c.read_at < read_at)
    ).scalar()
    if before is not None and before > odometer:
        raise HttpError(
            409, f"Odometer must be at least {before} km: an earlier reading of this van is {before} km"
        )
    after = ctx.db.execute(
        sa.select(sa.func.min(readings.c.odometer_km)).where(*same_van, readings.c.read_at > read_at)
    ).scalar()
    if after is not None and after < odometer:
        raise HttpError(409, f"Odometer can be at most {after} km: a later reading of this van is {after} km")


def before_create(input: CreateReading, ctx: HookContext) -> CreateReading:
    """POST /readings (and each row of an import)."""
    _check(ctx, input.van_id, input.read_at, input.odometer_km, input.litres, None)
    return input


def before_update(row: Reading, change: Change[UpdateReading], ctx: HookContext) -> None:
    """PATCH /readings/:id: the same rules on the row as it will be stored."""
    if change.op == "counter":
        return
    body = change.input
    sent = body.model_fields_set
    van_id = body.van_id if "van_id" in sent and body.van_id is not None else row.van_id
    read_at = body.read_at if "read_at" in sent and body.read_at is not None else row.read_at
    odometer = body.odometer_km if "odometer_km" in sent and body.odometer_km is not None else row.odometer_km
    litres = body.litres if "litres" in sent else row.litres
    _check(ctx, van_id, read_at, odometer, litres, row.id)
