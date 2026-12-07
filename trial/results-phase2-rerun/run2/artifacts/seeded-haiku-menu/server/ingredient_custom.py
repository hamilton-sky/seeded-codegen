'''Hand-written rules for Ingredient: the hooks the generated router calls and the handlers of its custom actions.

seeded-codegen wrote this stub once and never touches this file again; it is yours to edit. A raised
HttpError(status, message) answers that status with {'error': message}; any other error answers 500. Either way
every write of the request is undone.

hookSets is not declared: the generated tests treat every server-set and defaulted field as one a hook may change.
'''

from sqlalchemy import select

from server.dish_custom import price_line, recalc_dish
from server.hooks import Change, HookContext
from server.models.ingredient import CreateIngredient, Ingredient, UpdateIngredient
from server.tables.dish_line import dish_lines


def before_create(input: CreateIngredient, ctx: HookContext) -> CreateIngredient:
    '''Runs on POST /ingredients before the insert.'''
    return input


def before_update(row: Ingredient, change: Change[UpdateIngredient], ctx: HookContext) -> None:
    '''Runs on PATCH /ingredients/:id before the write.'''


def after_update(row: Ingredient, before: Ingredient, ctx: HookContext) -> None:
    '''Runs on PATCH /ingredients/:id after the write: a new price restores every recipe line that uses it, and their dishes' margins.'''
    if row.cost_per_unit == before.cost_per_unit:
        return
    lines = ctx.db.execute(
        select(dish_lines.c.id, dish_lines.c.quantity, dish_lines.c.dish_id).where(dish_lines.c.ingredient_id == row.id)
    ).all()
    dish_ids: set[str] = set()
    for line in lines:
        price_line(ctx.db, line.id, line.quantity, row.id)
        dish_ids.add(line.dish_id)
    for dish_id in dish_ids:
        recalc_dish(ctx.db, dish_id)
