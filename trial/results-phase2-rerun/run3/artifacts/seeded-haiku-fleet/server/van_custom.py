"""Hand-written rules for Van: the hooks the generated router calls and the handlers of its custom actions.

seeded-codegen wrote this stub once and never touches this file again; it is yours to edit. A raised
HttpError(status, message) answers that status with {"error": message}; any other error answers 500. Either way
every write of the request is undone.

hookSets is not declared: the generated tests treat every server-set and defaulted field as one a hook may change.
"""

from sqlalchemy import func, select

from server.hooks import Change, HookContext
from server.http import HttpError
from server.models.van import CreateVan, UpdateVan, Van
from server.tables.reading import readings


def _check_fuel_and_tank(fuel: str, tank: int | None) -> None:
    """An electric van has no tank; every other van must have one."""
    if fuel == "electric":
        if tank is not None:
            raise HttpError(400, "An electric van has no tank: leave the tank size out")
    elif tank is None:
        raise HttpError(400, "A diesel or petrol van needs its tank size in litres")


def before_create(input: CreateVan, ctx: HookContext) -> CreateVan:
    """
    Runs on POST /vans after the body validated, before the insert. Return the input to insert, as is or changed
    (input.model_copy(update={...})). Raise HttpError(status, message) to refuse the request: nothing is written.
    ctx.db is the transaction this hook and the insert share.
    """
    _check_fuel_and_tank(input.fuel, input.tank_litres)
    return input


def before_update(row: Van, change: Change[UpdateVan], ctx: HookContext) -> None:
    """
    Runs on PATCH /vans/:id after the body validated, before anything is written, with the current row and the
    change (change.op is "replace", "update" or "counter"). Raise HttpError(status, message) to refuse the request:
    nothing is written. ctx.db is the transaction this hook and the write share.
    """
    if change.op == "counter":
        return
    inp = change.input
    sent = inp.model_dump(exclude_unset=True)

    fuel: str = row.fuel
    if inp.fuel is not None and "fuel" in sent:
        fuel = inp.fuel

    tank: int | None = row.tank_litres
    if change.op == "replace":
        # A PUT sends the whole row: a tank left out means none.
        tank = inp.tank_litres
    elif "tank_litres" in sent:
        tank = inp.tank_litres

    _check_fuel_and_tank(fuel, tank)

    # The van's existing readings must still fit the van as it will be stored.
    max_litres: float | None = ctx.db.execute(
        select(func.max(readings.c.litres)).where(readings.c.van_id == row.id)
    ).scalar()
    if max_litres is not None:
        if fuel == "electric":
            raise HttpError(409, "This van has readings with fuel, so it can't become electric")
        if tank is not None and max_litres > tank:
            raise HttpError(409, f"A reading already puts in more litres than a {tank}-litre tank holds")
