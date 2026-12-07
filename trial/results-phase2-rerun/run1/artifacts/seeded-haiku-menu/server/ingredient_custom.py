# Hand-written rules for Ingredient: the hooks the generated router calls.
# A change of price re-costs every recipe line that uses the ingredient, and the margins of those dishes.

from sqlalchemy import select, update

from server.dish_custom import line_cost, refresh_margin, whole_cents
from server.hooks import Change, HookContext, InputChange
from server.http import HttpError
from server.models.ingredient import CreateIngredient, Ingredient, UpdateIngredient
from server.tables.dish_line import dish_lines


def before_create(input: CreateIngredient, ctx: HookContext) -> CreateIngredient:
    if not whole_cents(input.cost_per_unit):
        raise HttpError(400, 'Cost per unit (€) must be a whole number of cents, like 12.50')
    return input


def before_update(row: Ingredient, change: Change[UpdateIngredient], ctx: HookContext) -> None:
    if not isinstance(change, InputChange):
        return
    cost = change.input.cost_per_unit
    if cost is not None and not whole_cents(cost):
        raise HttpError(400, 'Cost per unit (€) must be a whole number of cents, like 12.50')


def after_update(row: Ingredient, before: Ingredient, ctx: HookContext) -> None:
    if row.cost_per_unit == before.cost_per_unit:
        return
    lines = ctx.db.execute(
        select(dish_lines.c.id, dish_lines.c.quantity, dish_lines.c.dish_id).where(dish_lines.c.ingredient_id == row.id)
    ).all()
    dish_ids: set[str] = set()
    for line_id, quantity, dish_id in lines:
        ctx.db.execute(
            update(dish_lines).where(dish_lines.c.id == line_id).values(line_cost=line_cost(quantity, row.cost_per_unit))
        )
        dish_ids.add(dish_id)
    for dish_id in sorted(dish_ids):
        refresh_margin(ctx.db, dish_id)
