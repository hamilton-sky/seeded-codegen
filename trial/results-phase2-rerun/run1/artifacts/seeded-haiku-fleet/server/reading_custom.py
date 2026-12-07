"""Hand-written rules for Reading: the hooks the generated router calls and the handlers of its custom actions.

seeded-codegen wrote this stub once and never touches this file again; it is yours to edit. A raised
HttpError(status, message) answers that status with {"error": message}; any other error answers 500. Either way
every write of the request is undone.

hookSets is not declared: the generated tests treat every server-set and defaulted field as one a hook may change.
"""

from datetime import UTC, datetime
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.engine import Connection

from server.hooks import Change, HookContext
from server.http import HttpError
from server.models.reading import CreateReading, Reading, UpdateReading
from server.tables.reading import readings
from server.tables.van import vans


def _check_order(conn: Connection, van_id: str, read_at: str, odometer_km: int, own_id: str | None) -> None:
    """The odometer only goes up along a van's readings in time order."""
    same_van = readings.c.van_id == van_id
    others = [] if own_id is None else [readings.c.id != own_id]
    # Stored times are fixed-width UTC strings, so comparing the text compares the times.
    highest_before = conn.execute(
        select(func.max(readings.c.odometer_km)).where(same_van, readings.c.read_at <= read_at, *others)
    ).scalar()
    if highest_before is not None and highest_before > odometer_km:
        raise HttpError(409, f"The odometer can't go down: an earlier reading of this van is at {highest_before} km")
    lowest_after = conn.execute(
        select(func.min(readings.c.odometer_km)).where(same_van, readings.c.read_at >= read_at, *others)
    ).scalar()
    if lowest_after is not None and lowest_after < odometer_km:
        raise HttpError(409, f"The odometer is above a later reading of this van, at {lowest_after} km")


def _check(
    ctx: HookContext,
    *,
    van_id: str,
    read_at: str,
    odometer_km: int,
    litres: float | None,
    cost: float | None,
    own_id: str | None,
) -> None:
    """The rules of one reading, whether it is typed, edited or imported."""
    van = ctx.db.execute(select(vans.c.fuel, vans.c.tank_litres).where(vans.c.id == van_id)).first()
    if van is None:
        raise HttpError(400, "Choose a van that exists")
    when = datetime.fromisoformat(read_at)
    if when > datetime.now(UTC):
        raise HttpError(400, "Read at can't be in the future")
    if cost is not None and abs(cost * 100 - round(cost * 100)) > 1e-6:
        raise HttpError(400, "Cost (€) must be in whole cents, like 61.50")
    if litres is not None:
        if van.fuel == "electric":
            raise HttpError(409, "An electric van takes no fuel: leave litres out")
        if van.tank_litres is not None and litres > van.tank_litres:
            raise HttpError(409, f"Litres can't be more than the van's tank of {van.tank_litres} litres")
    _check_order(ctx.db, van_id, read_at, odometer_km, own_id)


def before_create(input: CreateReading, ctx: HookContext) -> CreateReading:
    """A new reading, typed or imported: checked against the van's other readings, in this same transaction."""
    _check(
        ctx,
        van_id=input.van_id,
        read_at=input.read_at,
        odometer_km=input.odometer_km,
        litres=input.litres,
        cost=input.cost,
        own_id=None,
    )
    return input


def before_update(row: Reading, change: Change[UpdateReading], ctx: HookContext) -> None:
    """An edit: the merged reading (the row with the body over it) must pass the same rules as a new one."""
    if change.op == "counter":
        return
    inp = change.input
    sent = inp.model_fields_set

    def merged(name: str) -> Any:
        if change.op == "replace" or name in sent:
            return getattr(inp, name)
        return getattr(row, name)

    _check(
        ctx,
        van_id=merged("van_id"),
        read_at=merged("read_at"),
        odometer_km=merged("odometer_km"),
        litres=merged("litres"),
        cost=merged("cost"),
        own_id=row.id,
    )
