'''Hand-written rules for DishLine: the hooks the generated router calls and the handlers of its custom actions.

A line's cost is its quantity times its ingredient's current price, rounded to the cent. Every write of a line
refreshes the cost and margin of the dish it belongs to.
'''

from sqlalchemy import Connection, select, update

from server.dish_custom import cents, dec, refresh_dish
from server.hooks import Change, HookContext
from server.http import HttpError
from server.models.dish_line import CreateDishLine, DishLine, UpdateDishLine
from server.tables.dish import dishes
from server.tables.dish_line import dish_lines
from server.tables.ingredient import ingredients


def check_quantity_decimals(quantity: float | None) -> None:
    '''A quantity has at most three decimals.'''
    if quantity is None:
        return
    thousandths = dec(quantity) * 1000
    if thousandths != thousandths.to_integral_value():
        raise HttpError(400, "Quantity (in the ingredient's unit) can have at most 3 decimals")


def check_links(conn: Connection, dish_id: str | None, ingredient_id: str | None) -> None:
    '''The dish and the ingredient must exist.'''
    if dish_id is not None and conn.execute(select(dishes.c.id).where(dishes.c.id == dish_id)).first() is None:
        raise HttpError(400, 'Choose a dish that exists')
    if ingredient_id is not None and conn.execute(select(ingredients.c.id).where(ingredients.c.id == ingredient_id)).first() is None:
        raise HttpError(400, 'Choose an ingredient that exists')


def settle_line(conn: Connection, line_id: str) -> str:
    '''Works out the line's cost from its stored quantity and ingredient price; returns its dish's id.'''
    line = conn.execute(
        select(dish_lines.c.quantity, dish_lines.c.ingredient_id, dish_lines.c.dish_id).where(dish_lines.c.id == line_id)
    ).one()
    price = conn.execute(
        select(ingredients.c.cost_per_unit).where(ingredients.c.id == line.ingredient_id)
    ).scalar_one()
    cost = cents(dec(line.quantity) * dec(price))
    conn.execute(update(dish_lines).where(dish_lines.c.id == line_id).values(line_cost=float(cost)))
    return str(line.dish_id)


def before_create(input: CreateDishLine, ctx: HookContext) -> CreateDishLine:
    '''Checks the quantity's decimals and that the dish and the ingredient exist.'''
    check_quantity_decimals(input.quantity)
    check_links(ctx.db, input.dish_id, input.ingredient_id)
    return input


def after_create(row: DishLine, ctx: HookContext) -> None:
    '''Sets the new line's cost and refreshes its dish's margin.'''
    dish_id = settle_line(ctx.db, row.id)
    refresh_dish(ctx.db, dish_id)


def before_update(row: DishLine, change: Change[UpdateDishLine], ctx: HookContext) -> None:
    '''Checks the new quantity's decimals and any new dish or ingredient.'''
    if change.op == 'counter':
        return
    check_quantity_decimals(change.input.quantity)
    check_links(ctx.db, change.input.dish_id, change.input.ingredient_id)


def after_update(row: DishLine, before: DishLine, ctx: HookContext) -> None:
    '''Re-works the line's cost and the margin of its dish (and of the old dish, if the line moved).'''
    dish_id = settle_line(ctx.db, row.id)
    refresh_dish(ctx.db, dish_id)
    if before.dish_id != dish_id:
        refresh_dish(ctx.db, before.dish_id)


def before_delete(row: DishLine, ctx: HookContext) -> None:
    '''Refreshes the dish's margin as it will be without this line.'''
    refresh_dish(ctx.db, row.dish_id, exclude_line_id=row.id)
