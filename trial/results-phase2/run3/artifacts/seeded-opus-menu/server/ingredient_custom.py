"""Hand-written rules for Ingredient: cost in whole cents; a new price or name reaches every recipe line and
every dish that uses the ingredient straight away.
"""

import sqlalchemy as sa

from server.dish_custom import has_at_most, line_cost, recompute_dish
from server.hooks import Change, HookContext
from server.http import HttpError
from server.models.ingredient import CreateIngredient, Ingredient, UpdateIngredient
from server.tables.dish_line import dish_lines


def _check_cost(value: float | None) -> None:
    if value is not None and not has_at_most(value, 2):
        raise HttpError(400, "Cost per unit (EUR) can have at most 2 decimals")


def before_create(input: CreateIngredient, ctx: HookContext) -> CreateIngredient:
    _check_cost(input.cost_per_unit)
    return input


def before_update(row: Ingredient, change: Change[UpdateIngredient], ctx: HookContext) -> None:
    if change.op == "counter":
        return
    _check_cost(change.input.cost_per_unit)


def after_update(row: Ingredient, before: Ingredient, ctx: HookContext) -> None:
    if row.cost_per_unit == before.cost_per_unit and row.name == before.name:
        return
    lines = ctx.db.execute(sa.select(dish_lines).where(dish_lines.c.ingredient_id == row.id)).all()
    dish_ids: set[str] = set()
    for line in lines:
        ctx.db.execute(
            sa.update(dish_lines)
            .where(dish_lines.c.id == line.id)
            .values(line_cost=line_cost(line.quantity, row.cost_per_unit), ingredient_name=row.name)
        )
        dish_ids.add(line.dish_id)
    for dish_id in dish_ids:
        recompute_dish(ctx.db, dish_id)
