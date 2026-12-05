"""Hand-written rules for DishLine: the hooks the generated router calls and the handlers of its custom actions.

Rules kept here:
- a quantity has at most three decimals (0.125 kilo);
- the dish and the ingredient must exist (400 otherwise);
- lineCost is the quantity times the ingredient's price, rounded to the cent, and the dish's cost, margin and
  lowMargin follow every added, changed or removed line.

hookSets: lineCost.
"""

import sqlalchemy as sa
from sqlalchemy import Connection

from server.dish_custom import check_decimals, recompute_dish, recompute_line
from server.hooks import Change, HookContext
from server.http import HttpError  # noqa: F401 (a before_* hook raises it to refuse)
from server.models.dish_line import CreateDishLine, DishLine, UpdateDishLine
from server.tables.dish import dishes
from server.tables.ingredient import ingredients

QUANTITY = "Quantity (in the ingredient's unit)"


def _require_dish(conn: Connection, dish_id: str | None) -> None:
    if dish_id is None:
        return
    if conn.execute(sa.select(dishes.c.id).where(dishes.c.id == dish_id)).first() is None:
        raise HttpError(400, "Choose a dish that exists")


def _require_ingredient(conn: Connection, ingredient_id: str | None) -> None:
    if ingredient_id is None:
        return
    if conn.execute(sa.select(ingredients.c.id).where(ingredients.c.id == ingredient_id)).first() is None:
        raise HttpError(400, "Choose an ingredient that exists")


def before_create(input: CreateDishLine, ctx: HookContext) -> CreateDishLine:
    """Three decimals at most; the dish and the ingredient exist."""
    check_decimals(input.quantity, 3, QUANTITY)
    _require_dish(ctx.db, input.dish_id)
    _require_ingredient(ctx.db, input.ingredient_id)
    return input


def after_create(row: DishLine, ctx: HookContext) -> None:
    """Prices the new line and its dish."""
    dish_id = recompute_line(ctx.db, row.id)
    if dish_id is not None:
        recompute_dish(ctx.db, dish_id)


def before_update(row: DishLine, change: Change[UpdateDishLine], ctx: HookContext) -> None:
    """Three decimals at most; a dish or ingredient sent exists."""
    if change.op == "counter":
        return
    check_decimals(getattr(change.input, "quantity", None), 3, QUANTITY)
    _require_dish(ctx.db, getattr(change.input, "dish_id", None))
    _require_ingredient(ctx.db, getattr(change.input, "ingredient_id", None))


def after_update(row: DishLine, before: DishLine, ctx: HookContext) -> None:
    """Prices the line again, and the dish it is on (and the one it left)."""
    dish_id = recompute_line(ctx.db, row.id)
    if dish_id is not None:
        recompute_dish(ctx.db, dish_id)
    if before.dish_id != row.dish_id:
        recompute_dish(ctx.db, before.dish_id)


def before_delete(row: DishLine, ctx: HookContext) -> None:
    """The dish's cost and margin without this line."""
    recompute_dish(ctx.db, row.dish_id, exclude_line_id=row.id)
