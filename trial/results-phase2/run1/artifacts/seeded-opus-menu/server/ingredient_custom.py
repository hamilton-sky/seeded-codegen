"""Hand-written rules for Ingredient: the hooks the generated router calls and the handlers of its custom actions.

Rules kept here:
- the cost per unit is in whole cents;
- a new price reprices every recipe line that uses the ingredient and every dish those lines are on, straight away.
"""

import sqlalchemy as sa

from server.dish_custom import check_decimals, recompute_dish, recompute_line
from server.hooks import Change, HookContext
from server.http import HttpError  # noqa: F401 (a before_* hook raises it to refuse)
from server.models.ingredient import CreateIngredient, Ingredient, UpdateIngredient
from server.tables.dish_line import dish_lines

LABEL = "Cost per unit (EUR)"


def before_create(input: CreateIngredient, ctx: HookContext) -> CreateIngredient:
    """Whole cents."""
    check_decimals(input.cost_per_unit, 2, LABEL)
    return input


def before_update(row: Ingredient, change: Change[UpdateIngredient], ctx: HookContext) -> None:
    """Whole cents."""
    if change.op == "counter":
        return
    check_decimals(getattr(change.input, "cost_per_unit", None), 2, LABEL)


def after_update(row: Ingredient, before: Ingredient, ctx: HookContext) -> None:
    """A new price: every line using the ingredient, and every dish holding such a line, is priced again."""
    if row.cost_per_unit == before.cost_per_unit:
        return
    line_ids = [r.id for r in ctx.db.execute(sa.select(dish_lines.c.id).where(dish_lines.c.ingredient_id == row.id))]
    dish_ids: set[str] = set()
    for line_id in line_ids:
        dish_id = recompute_line(ctx.db, line_id)
        if dish_id is not None:
            dish_ids.add(dish_id)
    for dish_id in sorted(dish_ids):
        recompute_dish(ctx.db, dish_id)
