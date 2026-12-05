"""Hand-written rules for Dish: the hooks the generated router calls and the effect of its publish move.

The costing rules live here too, shared by the Ingredient and DishLine hooks:
- a line costs its quantity times its ingredient's price, rounded to the cent;
- a dish costs its lines added up; its margin is (price - cost) / price as a percentage, rounded to two decimals;
- lowMargin is true when the margin is below the 65% floor.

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

#: The margin floor, in percent.
FLOOR = Decimal(65)
CENT = Decimal("0.01")


def dec(value: float) -> Decimal:
    """A float as the decimal it was written as (0.1 is 0.1, not 0.1000000000000000055)."""
    return Decimal(str(value))


def has_at_most_decimals(value: float, places: int) -> bool:
    """True when value has no more than `places` decimals."""
    d = dec(value)
    step = Decimal(1).scaleb(-places)
    return d == d.quantize(step, rounding=ROUND_HALF_UP)


def line_cost(quantity: float, cost_per_unit: float) -> Decimal:
    """The amount times the ingredient's price, rounded to the cent."""
    return (dec(quantity) * dec(cost_per_unit)).quantize(CENT, rounding=ROUND_HALF_UP)


def margin_of(price: float | Decimal, cost: Decimal) -> Decimal:
    """What we keep out of the price, as a percentage of it, rounded to two decimals."""
    p = price if isinstance(price, Decimal) else dec(price)
    if p <= 0:
        return Decimal(0)
    return ((p - cost) / p * 100).quantize(CENT, rounding=ROUND_HALF_UP)


def recompute_dish(conn: Connection, dish_id: str, exclude_line: str | None = None, price: float | None = None) -> None:
    """Stores a dish's cost, margin and lowMargin from its lines (leaving out `exclude_line`, about to be deleted)."""
    dish = conn.execute(sa.select(dishes.c.price).where(dishes.c.id == dish_id)).first()
    if dish is None:
        return
    query = sa.select(dish_lines.c.line_cost).where(dish_lines.c.dish_id == dish_id)
    if exclude_line is not None:
        query = query.where(dish_lines.c.id != exclude_line)
    total = sum((dec(r.line_cost) for r in conn.execute(query)), Decimal(0))
    cost = total.quantize(CENT, rounding=ROUND_HALF_UP)
    margin = margin_of(price if price is not None else dish.price, cost)
    conn.execute(
        sa.update(dishes)
        .where(dishes.c.id == dish_id)
        .values(cost=float(cost), margin=float(margin), low_margin=margin < FLOOR)
    )


def _check_price(price: float | None) -> None:
    if price is not None and not has_at_most_decimals(price, 2):
        raise HttpError(400, "Menu price (EUR) can have at most 2 decimals")


def before_create(input: CreateDish, ctx: HookContext) -> CreateDish:
    """A price in whole cents. A new dish has no recipe: cost 0, margin 100 (the column defaults)."""
    _check_price(input.price)
    return input


def before_update(row: Dish, change: Change[UpdateDish], ctx: HookContext) -> None:
    """A price in whole cents; a new price gives a new margin straight away."""
    if change.op == "counter":
        return
    price = change.input.price
    _check_price(price)
    if price is not None and price != row.price:
        recompute_dish(ctx.db, row.id, price=price)


def before_delete(row: Dish, ctx: HookContext) -> None:
    """A dish on the menu can't be deleted; any other takes its recipe with it (cascade)."""
    if row.status == "on-menu":
        raise HttpError(409, "A dish on the menu can't be deleted: take it back to draft or retire it first")


def publish(row: Dish, before: Dish, body: object, ctx: HookContext) -> Dish:
    """Never put a dish on the menu whose margin is below the 65% floor (the guard already refuses an empty recipe)."""
    recompute_dish(ctx.db, row.id)
    fresh = Dish.model_validate(ctx.db.execute(sa.select(dishes).where(dishes.c.id == row.id)).one()._mapping)
    if dec(fresh.margin) < FLOOR:
        raise HttpError(
            409,
            f"The margin is {fresh.margin:g}%, below the 65% floor: raise the price or rework the recipe first",
        )
    return fresh
