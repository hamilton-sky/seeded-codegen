"""Hand-written rules for Van: the hooks the generated router calls.

- A plate is 2 to 10 capital letters, digits and dashes (AB-123-CD): else 400.
- An electric van has no tank; every other van has one: else 400.
- A van's fuel or tank may not change so that a reading it already has breaks the litres rule: 409.
"""

import re

import sqlalchemy as sa

from server.hooks import Change, HookContext
from server.http import HttpError
from server.models.van import CreateVan, UpdateVan, Van
from server.tables.reading import readings

PLATE = re.compile(r"^[A-Z0-9-]{2,10}$")


def _num(value: float) -> str:
    """A number as a person reads it: 80, not 80.0."""
    return str(int(value)) if float(value).is_integer() else str(value)


def _check_plate(plate: str) -> None:
    if not PLATE.match(plate):
        raise HttpError(400, "Plate must be 2 to 10 capital letters, digits and dashes, like AB-123-CD")


def _check_tank(fuel: str, tank: float | None) -> None:
    if fuel == "electric" and tank is not None:
        raise HttpError(400, "An electric van has no tank: leave Tank (litres) empty")
    if fuel != "electric" and tank is None:
        raise HttpError(400, "Enter the tank (litres) of a diesel or petrol van")


def before_create(input: CreateVan, ctx: HookContext) -> CreateVan:
    """POST /vans: the plate's shape and the tank rule."""
    _check_plate(input.plate)
    _check_tank(input.fuel, input.tank_litres)
    return input


def before_update(row: Van, change: Change[UpdateVan], ctx: HookContext) -> None:
    """PATCH /vans/:id: the same rules on the row as it will be stored, and the van's readings must still fit."""
    if change.op == "counter":
        return
    sent = change.input.model_fields_set
    plate = change.input.plate if "plate" in sent and change.input.plate is not None else row.plate
    fuel = change.input.fuel if "fuel" in sent and change.input.fuel is not None else row.fuel
    tank = change.input.tank_litres if "tank_litres" in sent else row.tank_litres
    _check_plate(plate)
    _check_tank(fuel, tank)

    most = ctx.db.execute(
        sa.select(sa.func.max(readings.c.litres)).where(readings.c.van_id == row.id, readings.c.litres.is_not(None))
    ).scalar()
    if most is None:
        return
    if fuel == "electric":
        raise HttpError(409, "This van has readings with fuel put in, so it cannot be electric")
    if tank is not None and most > tank:
        raise HttpError(
            409, f"This van has a reading of {_num(most)} litres, so its tank cannot be smaller than that"
        )
