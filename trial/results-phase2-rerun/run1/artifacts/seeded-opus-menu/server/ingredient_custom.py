"""Hand-written rules for Ingredient: the hooks the generated router calls and the handlers of its custom actions.

What the spec cannot say, kept here:
- the cost per unit is in whole cents (at most 2 decimals): 400;
- a new price (or name) reaches every recipe line that uses the ingredient and every dish that holds such a line,
  straight away, in the same transaction.
"""

from sqlalchemy import select

from server.dish_custom import decimals_ok, recompute_dish
from server.dish_line_custom import settle_line
from server.hooks import Change, HookContext
from server.http import HttpError
from server.models.ingredient import CreateIngredient, Ingredient, UpdateIngredient
from server.tables.dish_line import dish_lines


def _check_cost(value: float | None) -> None:
    if not decimals_ok(value, 2):
        raise HttpError(400, "Cost per unit (EUR) can have at most 2 decimals")


def before_create(input: CreateIngredient, ctx: HookContext) -> CreateIngredient:
    """Checks the price's cents."""
    _check_cost(input.cost_per_unit)
    return input


def before_update(row: Ingredient, change: Change[UpdateIngredient], ctx: HookContext) -> None:
    """Checks a new price's cents."""
    if change.op == "counter":
        return
    _check_cost(change.input.cost_per_unit)


def after_update(row: Ingredient, before: Ingredient, ctx: HookContext) -> None:
    """Prices every line that uses the ingredient again, then works out every dish that holds one."""
    if row.cost_per_unit == before.cost_per_unit and row.name == before.name:
        return
    lines = ctx.db.execute(select(dish_lines.c.id).where(dish_lines.c.ingredient_id == row.id)).all()
    touched: set[str] = set()
    for (line_id,) in lines:
        dish_id = settle_line(ctx.db, line_id)
        if dish_id is not None:
            touched.add(dish_id)
    for dish_id in sorted(touched):
        recompute_dish(ctx.db, dish_id)
