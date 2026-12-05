"""Hand-written rules for DishLine: quantities to three decimals, known dish and ingredient, and the line's cost
kept with its dish's cost and margin.

hookSets: lineCost (and ingredientName, the line's heading).
"""

import sqlalchemy as sa
from sqlalchemy import Connection

from server.dish_custom import has_at_most_decimals, line_cost, recompute_dish
from server.hooks import Change, HookContext
from server.http import HttpError
from server.models.dish_line import CreateDishLine, DishLine, UpdateDishLine
from server.tables.dish import dishes
from server.tables.dish_line import dish_lines
from server.tables.ingredient import ingredients


def _check_quantity(quantity: float | None) -> None:
    if quantity is not None and not has_at_most_decimals(quantity, 3):
        raise HttpError(400, "Quantity can have at most 3 decimals")


def _check_dish(conn: Connection, dish_id: str | None) -> None:
    if dish_id is not None and conn.execute(sa.select(dishes.c.id).where(dishes.c.id == dish_id)).first() is None:
        raise HttpError(400, "Choose a dish that exists")


def _check_ingredient(conn: Connection, ingredient_id: str | None) -> None:
    if (
        ingredient_id is not None
        and conn.execute(sa.select(ingredients.c.id).where(ingredients.c.id == ingredient_id)).first() is None
    ):
        raise HttpError(400, "Choose an ingredient that exists")


def settle_line(conn: Connection, line_id: str) -> str | None:
    """Stores the line's cost and ingredient name; answers its dish's id."""
    line = conn.execute(sa.select(dish_lines).where(dish_lines.c.id == line_id)).first()
    if line is None:
        return None
    ing = conn.execute(sa.select(ingredients).where(ingredients.c.id == line.ingredient_id)).first()
    if ing is None:
        return line.dish_id
    conn.execute(
        sa.update(dish_lines)
        .where(dish_lines.c.id == line_id)
        .values(line_cost=float(line_cost(line.quantity, ing.cost_per_unit)), ingredient_name=ing.name)
    )
    return line.dish_id


def before_create(input: CreateDishLine, ctx: HookContext) -> CreateDishLine:
    """Quantity to three decimals; the dish and the ingredient must exist (400)."""
    _check_quantity(input.quantity)
    _check_dish(ctx.db, input.dish_id)
    _check_ingredient(ctx.db, input.ingredient_id)
    return input


def after_create(row: DishLine, ctx: HookContext) -> None:
    """The line's cost, then its dish's cost and margin."""
    dish_id = settle_line(ctx.db, row.id)
    if dish_id is not None:
        recompute_dish(ctx.db, dish_id)


def before_update(row: DishLine, change: Change[UpdateDishLine], ctx: HookContext) -> None:
    """Quantity to three decimals; a new dish or ingredient must exist (400)."""
    if change.op == "counter":
        return
    _check_quantity(change.input.quantity)
    _check_dish(ctx.db, change.input.dish_id)
    _check_ingredient(ctx.db, change.input.ingredient_id)


def after_update(row: DishLine, before: DishLine, ctx: HookContext) -> None:
    """The line's new cost, and the cost and margin of its dish (and of the dish it left)."""
    dish_id = settle_line(ctx.db, row.id)
    if dish_id is not None:
        recompute_dish(ctx.db, dish_id)
    if before.dish_id != row.dish_id:
        recompute_dish(ctx.db, before.dish_id)


def before_delete(row: DishLine, ctx: HookContext) -> None:
    """The dish's cost and margin without this line."""
    recompute_dish(ctx.db, row.dish_id, exclude_line=row.id)
