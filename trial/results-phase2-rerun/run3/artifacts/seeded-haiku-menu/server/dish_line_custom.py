"""Hand-written rules for DishLine: the hooks the generated router calls and the handlers of its custom actions.

seeded-codegen wrote this stub once and never touches this file again; it is yours to edit. A raised
HttpError(status, message) answers that status with {"error": message}; any other error answers 500. Either way
every write of the request is undone.

hookSets: lineCost. The generated tests assert these fields for presence and type only.
"""

from typing import Any

import sqlalchemy as sa

from server.dish_custom import check_recipe_open, decimal_places, line_cost_of, refresh_dish
from server.hooks import Change, HookContext
from server.http import HttpError
from server.models.dish_line import CreateDishLine, DishLine, UpdateDishLine
from server.tables.dish_line import dish_lines
from server.tables.ingredient import ingredients

QUANTITY_LABEL = "Quantity (in the ingredient's unit)"


def check_quantity(value: object) -> None:
    """A quantity has at most three decimals (0.125 kilo)."""
    if value is not None and decimal_places(value) > 3:
        raise HttpError(400, f"{QUANTITY_LABEL} can have at most 3 decimals")


def ingredient_or_refuse(conn: sa.Connection, ingredient_id: str) -> sa.Row[Any]:
    """The ingredient row, or a 400 when there is no such ingredient."""
    row = conn.execute(
        sa.select(ingredients.c.id, ingredients.c.name, ingredients.c.cost_per_unit).where(
            ingredients.c.id == ingredient_id
        )
    ).first()
    if row is None:
        raise HttpError(400, "Choose an existing ingredient")
    return row


def before_create(input: CreateDishLine, ctx: HookContext) -> CreateDishLine:
    """The quantity has at most three decimals; the dish's recipe is open and the ingredient exists."""
    check_quantity(input.quantity)
    check_recipe_open(ctx.db, input.dish_id)
    ingredient_or_refuse(ctx.db, input.ingredient_id)
    return input


def after_create(row: DishLine, ctx: HookContext) -> None:
    """Settles the line's cost and ingredient name, then the dish's margin."""
    ing = ingredient_or_refuse(ctx.db, row.ingredient_id)
    ctx.db.execute(
        dish_lines.update()
        .where(dish_lines.c.id == row.id)
        .values(line_cost=line_cost_of(row.quantity, ing.cost_per_unit), ingredient_name=ing.name)
    )
    refresh_dish(ctx.db, row.dish_id)


def before_update(row: DishLine, change: Change[UpdateDishLine], ctx: HookContext) -> None:
    """Checks the new quantity, the dish it moves to (its recipe must be open) and the new ingredient."""
    if change.op == "counter":
        return
    inp = change.input
    check_quantity(inp.quantity)
    if inp.dish_id is not None and inp.dish_id != row.dish_id:
        check_recipe_open(ctx.db, inp.dish_id)
    if inp.ingredient_id is not None:
        ingredient_or_refuse(ctx.db, inp.ingredient_id)


def after_update(row: DishLine, before: DishLine, ctx: HookContext) -> None:
    """Recomputes the line's cost and name, and the margin of the dish (and the one it left)."""
    ing = ingredient_or_refuse(ctx.db, row.ingredient_id)
    ctx.db.execute(
        dish_lines.update()
        .where(dish_lines.c.id == row.id)
        .values(line_cost=line_cost_of(row.quantity, ing.cost_per_unit), ingredient_name=ing.name)
    )
    refresh_dish(ctx.db, row.dish_id)
    if before.dish_id != row.dish_id:
        refresh_dish(ctx.db, before.dish_id)


def before_delete(row: DishLine, ctx: HookContext) -> None:
    """Deleting a line: the dish's margin is worked out without it, in the same transaction."""
    check_recipe_open(ctx.db, row.dish_id)
    refresh_dish(ctx.db, row.dish_id, exclude_line_id=row.id)
