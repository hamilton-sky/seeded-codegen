"""Hand-written rules for Reading: the hooks the generated router calls and the handlers of its custom actions.

seeded-codegen wrote this stub once and never touches this file again; it is yours to edit. A raised
HttpError(status, message) answers that status with {"error": message}; any other error answers 500. Either way
every write of the request is undone.

hookSets: vanId. The generated tests assert these fields for presence and type only.
"""

from datetime import UTC, datetime

from sqlalchemy import Connection, select

from server.hooks import Change, HookContext
from server.http import HttpError
from server.models.reading import CreateReading, Reading, UpdateReading
from server.tables.van import vans


def _check_reading(db: Connection, van_id: str, read_at: str, litres: float | None) -> None:
    """The rules a reading must meet on its own van: the van exists, the time is not in the future, and the litres fit the van."""
    van = db.execute(select(vans.c.fuel, vans.c.tank_litres).where(vans.c.id == van_id)).first()
    if van is None:
        raise HttpError(400, "Choose a van that exists")
    if datetime.fromisoformat(read_at) > datetime.now(UTC):
        raise HttpError(400, "Read at can't be in the future")
    if litres is None:
        return
    if van.fuel == "electric":
        raise HttpError(409, "An electric van takes no fuel, so a reading can't have litres")
    if van.tank_litres is not None and litres > van.tank_litres:
        raise HttpError(409, f"Litres can't be more than the van's tank ({van.tank_litres} litres)")


def before_create(input: CreateReading, ctx: HookContext) -> CreateReading:
    """
    Runs on POST /readings after the body validated, before the insert. Return the input to insert, as is or changed
    (input.model_copy(update={...})). Raise HttpError(status, message) to refuse the request: nothing is written.
    ctx.db is the transaction this hook and the insert share.
    """
    _check_reading(ctx.db, input.van_id, input.read_at, input.litres)
    return input


def before_update(row: Reading, change: Change[UpdateReading], ctx: HookContext) -> None:
    """
    Runs on PATCH /readings/:id after the body validated, before anything is written, with the current row and the
    change (change.op is "replace", "update" or "counter"). Raise HttpError(status, message) to refuse the request:
    nothing is written. ctx.db is the transaction this hook and the write share.
    """
    if change.op == "counter":
        return
    inp = change.input
    sent = inp.model_dump(exclude_unset=True)

    van_id: str = row.van_id
    if inp.van_id is not None and "van_id" in sent:
        van_id = inp.van_id
    read_at: str = row.read_at
    if inp.read_at is not None and "read_at" in sent:
        read_at = inp.read_at

    litres: float | None = row.litres
    if change.op == "replace":
        # A PUT sends the whole row: a litres left out means none.
        litres = inp.litres
    elif "litres" in sent:
        litres = inp.litres

    _check_reading(ctx.db, van_id, read_at, litres)
