"""Hand-written rules for Dish: the hooks the generated router calls and the handlers of its custom actions.

seeded-codegen wrote this stub once and never touches this file again; it is yours to edit. A raised
HttpError(status, message) answers that status with {"error": message}; any other error answers 500. Either way
every write of the request is undone.

hookSets: margin, lowMargin. The generated tests assert these fields for presence and type only.
"""

from decimal import ROUND_HALF_UP, Decimal
from typing import Any

import sqlalchemy as sa

from server.hooks import Change, HookContext
from server.http import HttpError
from server.models.dish import CreateDish, Dish, UpdateDish
from server.tables.dish import dishes
from server.tables.dish_line import dish_lines

#: A margin below this percentage of the price is under the floor.
MARGIN_FLOOR = Decimal(65)
#: Money is kept to the cent.
CENT = Decimal("0.01")
#: The states in which a dish's recipe may change.
RECIPE_OPEN = ("draft", "retired")


def dec(value: Any) -> Decimal:
    """An exact decimal of a number as it was written (12.5 is 12.5)."""
    return Decimal(str(value))


def decimal_places(value: Any) -> int:
    """How many decimals a number was written with (0 for a whole number)."""
    return max(0, -int(dec(value).as_tuple().exponent))


def check_cents(value: Any, label: str) -> None:
    """A euro amount in whole cents: at most two decimals."""
    if value is not None and decimal_places(value) > 2:
        raise HttpError(400, f"{label} must be in whole cents, like 12.50")


def line_cost_of(quantity: Any, cost_per_unit: Any) -> float:
    """The amount times the ingredient's price, rounded to the cent."""
    return float((dec(quantity) * dec(cost_per_unit)).quantize(CENT, rounding=ROUND_HALF_UP))


def dish_margin(conn: sa.Connection, dish_id: str, price: Any, exclude_line_id: str | None = None) -> Decimal:
    """The margin in percent of the price: (price - cost of the recipe) / price, rounded to two decimals."""
    query = sa.select(dish_lines.c.line_cost).where(dish_lines.c.dish_id == dish_id)
    if exclude_line_id is not None:
        query = query.where(dish_lines.c.id != exclude_line_id)
    cost = sum((dec(c) for c in conn.execute(query).scalars()), Decimal(0))
    p = dec(price)
    return ((p - cost) / p * 100).quantize(CENT, rounding=ROUND_HALF_UP)


def refresh_dish(conn: sa.Connection, dish_id: str, price: Any = None, exclude_line_id: str | None = None) -> None:
    """Stores the dish's margin and whether it is below the floor, from its recipe and price."""
    if price is None:
        price = conn.execute(sa.select(dishes.c.price).where(dishes.c.id == dish_id)).scalar_one_or_none()
        if price is None:
            return
    margin = dish_margin(conn, dish_id, price, exclude_line_id)
    conn.execute(
        dishes.update().where(dishes.c.id == dish_id).values(margin=float(margin), low_margin=margin < MARGIN_FLOOR)
    )


def check_recipe_open(conn: sa.Connection, dish_id: str) -> None:
    """The dish exists and its recipe may change (it is a draft or retired)."""
    status = conn.execute(sa.select(dishes.c.status).where(dishes.c.id == dish_id)).scalar_one_or_none()
    if status is None:
        raise HttpError(400, "Choose an existing dish")
    if status not in RECIPE_OPEN:
        raise HttpError(409, "The recipe of a dish that is on the menu can't be changed: take it back to draft first")


def before_create(input: CreateDish, ctx: HookContext) -> CreateDish:
    """A new dish's price is in whole cents. Its margin starts at 100 (an empty recipe costs nothing)."""
    check_cents(input.price, "Menu price (€)")
    return input


def before_update(row: Dish, change: Change[UpdateDish], ctx: HookContext) -> None:
    """A new price moves the margin; a dish on the menu may not be priced below the floor."""
    if change.op == "counter":
        return
    price = getattr(change.input, "price", None)
    if price is None:
        return
    check_cents(price, "Menu price (€)")
    margin = dish_margin(ctx.db, row.id, price)
    if row.status == "on-menu" and margin < MARGIN_FLOOR:
        raise HttpError(
            409,
            f"A dish on the menu can't go below the 65% margin floor: at this price it keeps {margin:.2f}%",
        )
    ctx.db.execute(
        dishes.update().where(dishes.c.id == row.id).values(margin=float(margin), low_margin=margin < MARGIN_FLOOR)
    )


def before_delete(row: Dish, ctx: HookContext) -> None:
    """A dish on the menu can't be deleted; any other dish takes its recipe with it."""
    if row.status == "on-menu":
        raise HttpError(409, "A dish on the menu can't be deleted: take it off the menu first")


def publish(row: Dish, before: Dish, body: object, ctx: HookContext) -> Dish:
    """Putting a dish on the menu: its margin must be at or above the floor (the recipe guard covers an empty one)."""
    if row.low_margin:
        raise HttpError(
            409,
            f"This dish's margin is {row.margin:.2f}%, below the 65% floor: change its price or recipe before putting it on the menu",
        )
    return row
