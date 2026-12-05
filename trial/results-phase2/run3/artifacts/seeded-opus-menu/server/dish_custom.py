"""Hand-written rules for Dish: price in whole cents, cost/margin/lowMargin worked out from the recipe,
no publishing below the 65% floor, no deleting a dish on the menu.

hookSets: cost, margin, lowMargin.
"""

from decimal import ROUND_HALF_UP, Decimal

import sqlalchemy as sa
from sqlalchemy import Connection

from server.hooks import Change, HookContext
from server.http import HttpError
from server.models.dish import CreateDish, Dish, UpdateDish
from server.tables.dish import dishes
from server.tables.dish_line import dish_lines

FLOOR = Decimal(65)
CENT = Decimal("0.01")


def dec(value: float) -> Decimal:
    """A JSON number as the exact decimal it was written as."""
    return Decimal(str(value))


def has_at_most(value: float, places: int) -> bool:
    """True when value has at most `places` decimals."""
    d = dec(value)
    return d == d.quantize(Decimal(1).scaleb(-places))


def cents(value: Decimal) -> Decimal:
    return value.quantize(CENT, rounding=ROUND_HALF_UP)


def line_cost(quantity: float, cost_per_unit: float) -> float:
    """The amount times the ingredient's price, rounded to the cent."""
    return float(cents(dec(quantity) * dec(cost_per_unit)))


def recompute_dish(
    conn: Connection, dish_id: str, *, exclude_line: str | None = None, price: float | None = None
) -> None:
    """Stores the dish's cost (its lines added up), margin (% of the price, 2 decimals) and lowMargin."""
    if price is None:
        price = conn.execute(sa.select(dishes.c.price).where(dishes.c.id == dish_id)).scalar_one_or_none()
        if price is None:
            return
    query = sa.select(dish_lines.c.line_cost).where(dish_lines.c.dish_id == dish_id)
    if exclude_line is not None:
        query = query.where(dish_lines.c.id != exclude_line)
    total = sum((dec(v) for v in conn.execute(query).scalars()), Decimal(0))
    cost = cents(total)
    p = dec(price)
    margin = cents((p - cost) / p * 100)
    conn.execute(
        sa.update(dishes)
        .where(dishes.c.id == dish_id)
        .values(cost=float(cost), margin=float(margin), low_margin=margin < FLOOR)
    )


def _check_price(price: float | None) -> None:
    if price is not None and not has_at_most(price, 2):
        raise HttpError(400, "Menu price (EUR) can have at most 2 decimals")


def before_create(input: CreateDish, ctx: HookContext) -> CreateDish:
    """A new dish has no recipe: cost 0, margin 100 (the column defaults)."""
    _check_price(input.price)
    return input


def before_update(row: Dish, change: Change[UpdateDish], ctx: HookContext) -> None:
    """A new price changes the margin: stored now, the write leaves these columns alone."""
    if change.op == "counter":
        return
    price = change.input.price
    _check_price(price)
    if price is not None:
        recompute_dish(ctx.db, row.id, price=price)


def before_delete(row: Dish, ctx: HookContext) -> None:
    """A dish on the menu can't be deleted."""
    if row.status == "on-menu":
        raise HttpError(409, "A dish on the menu can't be deleted: retire it or take it back to draft first")


def publish(row: Dish, before: Dish, body: object, ctx: HookContext) -> Dish:
    """Never a dish whose margin is below the floor (the guard refuses an empty recipe)."""
    recompute_dish(ctx.db, row.id)
    fresh = Dish.model_validate(ctx.db.execute(sa.select(dishes).where(dishes.c.id == row.id)).one()._mapping)
    if fresh.low_margin:
        raise HttpError(
            409, f"The margin of {fresh.margin:g}% is below the 65% floor: raise the price or rework the recipe"
        )
    return fresh
