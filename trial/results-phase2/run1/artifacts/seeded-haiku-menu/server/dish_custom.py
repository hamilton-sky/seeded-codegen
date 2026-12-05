'''Hand-written rules for Dish: the hooks the generated router calls and the handlers of its custom actions.

A dish's margin is its price less its recipe's cost, as a percentage of the price, rounded to two decimals. A dish
below the 65% floor is never put on the menu, and a dish on the menu may not have its price lowered below the floor.
'''

from decimal import ROUND_HALF_UP, Decimal
from typing import Any

from sqlalchemy import Connection, select, update

from server.hooks import Change, HookContext
from server.http import HttpError
from server.models.dish import CreateDish, Dish, UpdateDish
from server.tables.dish import dishes
from server.tables.dish_line import dish_lines

MARGIN_FLOOR = Decimal(65)
CENT = Decimal('0.01')


def dec(value: Any) -> Decimal:
    '''A stored number as an exact decimal.'''
    return Decimal(repr(float(value)))


def cents(value: Decimal) -> Decimal:
    '''Rounded to the cent, halves up.'''
    return value.quantize(CENT, rounding=ROUND_HALF_UP)


def margin_of(price: Decimal, cost: Decimal) -> tuple[Decimal, bool]:
    '''The margin in percent, rounded to two decimals, and whether it is below the floor.'''
    margin = cents((price - cost) / price * 100)
    return margin, margin < MARGIN_FLOOR


def refresh_dish(
    conn: Connection,
    dish_id: str,
    *,
    price: float | None = None,
    exclude_line_id: str | None = None,
) -> tuple[Decimal, bool]:
    '''Stores the dish's margin and low-margin flag from its recipe lines, optionally leaving one line out.'''
    if price is None:
        price = conn.execute(select(dishes.c.price).where(dishes.c.id == dish_id)).scalar_one()
    stmt = select(dish_lines.c.line_cost).where(dish_lines.c.dish_id == dish_id)
    if exclude_line_id is not None:
        stmt = stmt.where(dish_lines.c.id != exclude_line_id)
    cost = sum((dec(v) for v in conn.execute(stmt).scalars()), Decimal(0))
    margin, low = margin_of(dec(price), cost)
    conn.execute(update(dishes).where(dishes.c.id == dish_id).values(margin=float(margin), low_margin=low))
    return margin, low


def dish_row(conn: Connection, dish_id: str) -> Dish:
    '''The stored dish, as the API answers it.'''
    row = conn.execute(select(dishes).where(dishes.c.id == dish_id)).one()
    return Dish.model_validate(row._mapping)


def before_create(input: CreateDish, ctx: HookContext) -> CreateDish:
    '''A new dish starts as a draft with no lines: margin 100, not low (the column defaults).'''
    return input


def before_update(row: Dish, change: Change[UpdateDish], ctx: HookContext) -> None:
    '''A price change re-works the margin; on the menu the new price may not drop the dish below the floor.'''
    if change.op == 'counter':
        return
    price = change.input.price
    if price is None or price == row.price:
        return
    _, low = refresh_dish(ctx.db, row.id, price=price)
    if low and row.status == 'on-menu':
        raise HttpError(409, 'A dish on the menu must keep a margin of at least 65%: take it off the menu to change this price')


def before_delete(row: Dish, ctx: HookContext) -> None:
    '''A dish on the menu is not deleted; any other dish goes with its recipe.'''
    if row.status == 'on-menu':
        raise HttpError(409, "A dish on the menu can't be deleted: take it off the menu first")


def publish(row: Dish, before: Dish, body: object, ctx: HookContext) -> Dish:
    '''Putting the dish on the menu: refused while its margin is below the floor (the recipe guard covers an empty one).'''
    _, low = refresh_dish(ctx.db, row.id)
    if low:
        raise HttpError(409, 'A dish below the 65% margin floor cannot go on the menu: raise its price or change its recipe')
    return dish_row(ctx.db, row.id)
