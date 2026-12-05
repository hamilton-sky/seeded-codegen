'''Hand-written rules for Ingredient: the hooks the generated router calls and the handlers of its custom actions.

When an ingredient's price changes, every recipe line that uses it is re-priced and the margins of those dishes
are refreshed straight away. An ingredient used in a dish cannot be deleted (the database refuses it).
'''

from sqlalchemy import select

from server.dish_custom import refresh_dish
from server.dish_line_custom import settle_line
from server.hooks import Change, HookContext
from server.models.ingredient import CreateIngredient, Ingredient, UpdateIngredient
from server.tables.dish_line import dish_lines


def before_create(input: CreateIngredient, ctx: HookContext) -> CreateIngredient:
    '''Nothing to add: the model checks the name, the unit and the price.'''
    return input


def before_update(row: Ingredient, change: Change[UpdateIngredient], ctx: HookContext) -> None:
    '''Nothing to check before a change.'''


def after_update(row: Ingredient, before: Ingredient, ctx: HookContext) -> None:
    '''A new price re-prices every recipe line that uses the ingredient and refreshes those dishes.'''
    if row.cost_per_unit == before.cost_per_unit:
        return
    line_ids = ctx.db.execute(select(dish_lines.c.id).where(dish_lines.c.ingredient_id == row.id)).scalars().all()
    dish_ids = {settle_line(ctx.db, line_id) for line_id in line_ids}
    for dish_id in dish_ids:
        refresh_dish(ctx.db, dish_id)
