"""Hand-written rules for DishLine: quantity up to 3 decimals, one line per ingredient, lineCost and the
ingredient's name kept on the line, and the dish's cost and margin kept up to date.

hookSets: lineCost.
"""

import sqlalchemy as sa
from sqlalchemy import Connection

from server.dish_custom import has_at_most, line_cost, recompute_dish
from server.hooks import Change, HookContext
from server.http import HttpError
from server.models.dish_line import CreateDishLine, DishLine, UpdateDishLine
from server.tables.dish import dishes
from server.tables.dish_line import dish_lines
from server.tables.ingredient import ingredients


def _check_quantity(quantity: float | None) -> None:
    if quantity is not None and not has_at_most(quantity, 3):
        raise HttpError(400, "Quantity (in the ingredient's unit) can have at most 3 decimals")


def _check_refs(conn: Connection, dish_id: str, ingredient_id: str, line_id: str | None) -> None:
    if conn.execute(sa.select(dishes.c.id).where(dishes.c.id == dish_id)).first() is None:
        raise HttpError(400, "Choose a dish that exists")
    if conn.execute(sa.select(ingredients.c.id).where(ingredients.c.id == ingredient_id)).first() is None:
        raise HttpError(400, "Choose an ingredient that exists")
    query = sa.select(dish_lines.c.id).where(
        dish_lines.c.dish_id == dish_id, dish_lines.c.ingredient_id == ingredient_id
    )
    if line_id is not None:
        query = query.where(dish_lines.c.id != line_id)
    if conn.execute(query).first() is not None:
        raise HttpError(409, "This ingredient is already in the dish's recipe")


def _settle(conn: Connection, line_id: str) -> None:
    """Stores the line's cost and ingredient name from its ingredient."""
    line = conn.execute(sa.select(dish_lines).where(dish_lines.c.id == line_id)).one()
    ing = conn.execute(sa.select(ingredients).where(ingredients.c.id == line.ingredient_id)).one()
    conn.execute(
        sa.update(dish_lines)
        .where(dish_lines.c.id == line_id)
        .values(line_cost=line_cost(line.quantity, ing.cost_per_unit), ingredient_name=ing.name)
    )


def before_create(input: CreateDishLine, ctx: HookContext) -> CreateDishLine:
    _check_quantity(input.quantity)
    _check_refs(ctx.db, input.dish_id, input.ingredient_id, None)
    return input


def after_create(row: DishLine, ctx: HookContext) -> None:
    _settle(ctx.db, row.id)
    recompute_dish(ctx.db, row.dish_id)


def before_update(row: DishLine, change: Change[UpdateDishLine], ctx: HookContext) -> None:
    if change.op == "counter":
        return
    _check_quantity(change.input.quantity)
    dish_id = change.input.dish_id or row.dish_id
    ingredient_id = change.input.ingredient_id or row.ingredient_id
    if dish_id != row.dish_id or ingredient_id != row.ingredient_id:
        _check_refs(ctx.db, dish_id, ingredient_id, row.id)


def after_update(row: DishLine, before: DishLine, ctx: HookContext) -> None:
    _settle(ctx.db, row.id)
    recompute_dish(ctx.db, row.dish_id)
    if before.dish_id != row.dish_id:
        recompute_dish(ctx.db, before.dish_id)


def before_delete(row: DishLine, ctx: HookContext) -> None:
    """The dish's cost without this line."""
    recompute_dish(ctx.db, row.dish_id, exclude_line=row.id)
