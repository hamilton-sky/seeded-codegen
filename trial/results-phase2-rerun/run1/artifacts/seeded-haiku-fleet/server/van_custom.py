"""Hand-written rules for Van: the hooks the generated router calls and the handlers of its custom actions.

seeded-codegen wrote this stub once and never touches this file again; it is yours to edit. A raised
HttpError(status, message) answers that status with {"error": message}; any other error answers 500. Either way
every write of the request is undone.

hookSets is not declared: the generated tests treat every server-set and defaulted field as one a hook may change.
"""

import re
from typing import Any

from sqlalchemy import func, select

from server.hooks import Change, HookContext
from server.http import HttpError
from server.models.van import CreateVan, UpdateVan, Van
from server.tables.reading import readings

PLATE = re.compile(r"[A-Z0-9-]{2,10}")


def _check_plate(plate: str) -> None:
    """Capital letters, digits and dashes, like AB-123-CD."""
    if not PLATE.fullmatch(plate):
        raise HttpError(400, "Plate must be capital letters, digits and dashes, like AB-123-CD")


def _check_fuel_tank(fuel: str, tank: int | None) -> None:
    """An electric van has no tank; every other van must have one."""
    if fuel == "electric":
        if tank is not None:
            raise HttpError(400, "An electric van has no tank: leave tankLitres out")
    elif tank is None:
        raise HttpError(400, "A diesel or petrol van needs its tank size in litres")


def _check_readings(ctx: HookContext, van_id: str, fuel: str, tank: int | None) -> None:
    """A change of fuel or tank may not contradict the van's existing readings."""
    if fuel == "electric":
        with_litres = ctx.db.execute(
            select(func.count()).where(readings.c.van_id == van_id, readings.c.litres.is_not(None))
        ).scalar()
        if with_litres:
            raise HttpError(409, "This van has readings with litres, so it can't be electric")
    if tank is not None:
        most = ctx.db.execute(select(func.max(readings.c.litres)).where(readings.c.van_id == van_id)).scalar()
        if most is not None and most > tank:
            raise HttpError(409, f"A reading of this van has {most:g} litres, more than the new tank of {tank} litres")


def before_create(input: CreateVan, ctx: HookContext) -> CreateVan:
    """A new van: its plate looks like a plate, and its tank matches its fuel."""
    _check_plate(input.plate)
    _check_fuel_tank(input.fuel, input.tank_litres)
    return input


def before_update(row: Van, change: Change[UpdateVan], ctx: HookContext) -> None:
    """An edit: the merged van (the row with the body over it) must pass the same rules as a new one."""
    if change.op == "counter":
        return
    inp = change.input
    sent = inp.model_fields_set

    def merged(name: str) -> Any:
        if change.op == "replace" or name in sent:
            return getattr(inp, name)
        return getattr(row, name)

    plate: str = merged("plate")
    fuel: str = merged("fuel")
    tank: int | None = merged("tank_litres")
    _check_plate(plate)
    _check_fuel_tank(fuel, tank)
    _check_readings(ctx, row.id, fuel, tank)
