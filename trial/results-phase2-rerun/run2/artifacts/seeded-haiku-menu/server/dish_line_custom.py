'''Hand-written rules for DishLine: the hooks the generated router calls and the handlers of its custom actions.

seeded-codegen wrote this stub once and never touches this file again; it is yours to edit. A raised
HttpError(status, message) answers that status with {'error': message}; any other error answers 500. Either way
every write of the request is undone.

hookSets: lineCost. The generated tests assert these fields for presence and type only.
'''

from sqlalchemy import Connection, select

from server.dish_custom import price_line, recalc_dish
from server.hooks import Change, HookContext
from server.http import HttpError
from server.models.dish_line import CreateDishLine, DishLine, UpdateDishLine
from server.tables.dish import dishes
from server.tables.ingredient import ingredients


def _dish_status(conn: Connection, dish_id: str) -> str | None:
    return conn.execute(select(dishes.c.status).where(dishes.c.id == dish_id)).scalar_one_or_none()


def _check_parents(conn: Connection, dish_id: str, ingredient_id: str) -> None:
    if _dish_status(conn, dish_id) is None:
        raise HttpError(400, 'Choose a dish that exists')
    if conn.execute(select(ingredients.c.id).where(ingredients.c.id == ingredient_id)).first() is None:
        raise HttpError(400, 'Choose an ingredient that exists')


def before_create(input: CreateDishLine, ctx: HookContext) -> CreateDishLine:
    '''Runs on POST /dish-lines before the insert: the dish and the ingredient must exist, and the dish must not be on the menu.'''
    _check_parents(ctx.db, input.dish_id, input.ingredient_id)
    if _dish_status(ctx.db, input.dish_id) == 'on-menu':
        raise HttpError(409, 'The recipe of a dish on the menu can not be changed: take the dish back to draft first')
    return input


def after_create(row: DishLine, ctx: HookContext) -> None:
    '''Runs on POST /dish-lines after the insert: stores the line's cost and the dish's margin.'''
    price_line(ctx.db, row.id, row.quantity, row.ingredient_id)
    recalc_dish(ctx.db, row.dish_id)


def before_update(row: DishLine, change: Change[UpdateDishLine], ctx: HookContext) -> None:
    '''Runs on PATCH /dish-lines/:id before the write: the new dish and ingredient must exist and the dish must not be on the menu.'''
    if change.op == 'counter':
        return
    dish_id = change.input.dish_id or row.dish_id
    ingredient_id = change.input.ingredient_id or row.ingredient_id
    _check_parents(ctx.db, dish_id, ingredient_id)
    if _dish_status(ctx.db, row.dish_id) == 'on-menu' or _dish_status(ctx.db, dish_id) == 'on-menu':
        raise HttpError(409, 'The recipe of a dish on the menu can not be changed: take the dish back to draft first')


def after_update(row: DishLine, before: DishLine, ctx: HookContext) -> None:
    '''Runs on PATCH /dish-lines/:id after the write: restores the line's cost and both dishes' margins.'''
    price_line(ctx.db, row.id, row.quantity, row.ingredient_id)
    recalc_dish(ctx.db, row.dish_id)
    if before.dish_id != row.dish_id:
        recalc_dish(ctx.db, before.dish_id)


def before_delete(row: DishLine, ctx: HookContext) -> None:
    '''Runs on DELETE /dish-lines/:id before the delete: the dish's margin is worked out without this line.'''
    recalc_dish(ctx.db, row.dish_id, exclude_line_id=row.id)
