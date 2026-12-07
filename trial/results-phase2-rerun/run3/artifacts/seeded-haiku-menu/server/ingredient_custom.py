"""Hand-written rules for Ingredient: the hooks the generated router calls and the handlers of its custom actions.

seeded-codegen wrote this stub once and never touches this file again; it is yours to edit. A raised
HttpError(status, message) answers that status with {"error": message}; any other error answers 500. Either way
every write of the request is undone.

hookSets is not declared: the generated tests treat every server-set and defaulted field as one a hook may change.
"""

import sqlalchemy as sa

from server.dish_custom import check_cents, line_cost_of, refresh_dish
from server.hooks import Change, HookContext
from server.http import HttpError  # noqa: F401 (a before_* hook raises it to refuse)
from server.models.ingredient import CreateIngredient, Ingredient, UpdateIngredient
from server.tables.dish_line import dish_lines

COST_LABEL = "Cost per unit (€)"


def before_create(input: CreateIngredient, ctx: HookContext) -> CreateIngredient:
    """A price is in whole cents."""
    check_cents(input.cost_per_unit, COST_LABEL)
    return input


def before_update(row: Ingredient, change: Change[UpdateIngredient], ctx: HookContext) -> None:
    """A new price is in whole cents."""
    if change.op == "counter":
        return
    check_cents(change.input.cost_per_unit, COST_LABEL)


def after_update(row: Ingredient, before: Ingredient, ctx: HookContext) -> None:
    """Every recipe line that uses this ingredient takes the new price and name; their dishes' margins follow."""
    lines = ctx.db.execute(
        sa.select(dish_lines.c.id, dish_lines.c.quantity, dish_lines.c.dish_id).where(
            dish_lines.c.ingredient_id == row.id
        )
    ).all()
    for line in lines:
        ctx.db.execute(
            dish_lines.update()
            .where(dish_lines.c.id == line.id)
            .values(line_cost=line_cost_of(line.quantity, row.cost_per_unit), ingredient_name=row.name)
        )
    for dish_id in sorted({line.dish_id for line in lines}):
        refresh_dish(ctx.db, dish_id)
