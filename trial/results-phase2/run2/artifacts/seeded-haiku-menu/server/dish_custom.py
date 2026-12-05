"""Hand-written rules for Dish: its cost, margin and low-margin flag, the margin floor for the menu, and the price and delete rules."""

from decimal import ROUND_HALF_UP, Decimal

import sqlalchemy as sa
from sqlalchemy import Connection

from server.hooks import Change, HookContext, InputChange
from server.http import HttpError
from server.models.dish import CreateDish, Dish, UpdateDish
from server.tables.dish import dishes
from server.tables.dish_line import dish_lines

# The lowest margin, in percent of the menu price, a dish may have and still go on the menu.
MARGIN_FLOOR = Decimal(65)
CENT = Decimal('0.01')


def _dec(value: float) -> Decimal:
    """A float as the decimal it was written as (12.5 is 12.5)."""
    return Decimal(repr(float(value)))


def _at_most_decimals(value: float, places: int, label: str) -> None:
    exponent = _dec(value).as_tuple().exponent
    if isinstance(exponent, int) and exponent < -places:
        raise HttpError(400, f'{label} can have at most {places} decimals')


def _refresh(conn: Connection, dish_id: str, price: float) -> None:
    """Stores the dish's cost (its lines added up), its margin at ``price`` and whether that margin is below the floor."""
    stmt = sa.select(dish_lines.c.line_cost).where(dish_lines.c.dish_id == dish_id)
    cost = sum((_dec(c) for c in conn.execute(stmt).scalars().all()), Decimal(0)).quantize(CENT)
    p = _dec(price)
    margin = ((p - cost) / p * 100).quantize(CENT, rounding=ROUND_HALF_UP)
    conn.execute(
        sa.update(dishes)
        .where(dishes.c.id == dish_id)
        .values(cost=float(cost), margin=float(margin), low_margin=bool(margin < MARGIN_FLOOR))
    )


def before_create(input: CreateDish, ctx: HookContext) -> CreateDish:
    _at_most_decimals(input.price, 2, 'Menu price (€)')
    return input


def before_update(row: Dish, change: Change[UpdateDish], ctx: HookContext) -> None:
    price = row.price
    if isinstance(change, InputChange) and change.input.price is not None:
        _at_most_decimals(change.input.price, 2, 'Menu price (€)')
        price = change.input.price
    # The margin depends on the price, so it is stored here, in the same transaction as the update.
    _refresh(ctx.db, row.id, price)


def before_delete(row: Dish, ctx: HookContext) -> None:
    if row.status == 'on-menu':
        raise HttpError(409, 'A dish on the menu cannot be deleted: take it off the menu first')


def publish(row: Dish, before: Dish, body: object, ctx: HookContext) -> Dish:
    # The move to on-menu is undone when this raises.
    if row.low_margin:
        raise HttpError(
            409,
            f'The margin ({row.margin:.2f}%) is below our floor of 65%: lower the cost or raise the price before putting the dish on the menu',
        )
    return row
