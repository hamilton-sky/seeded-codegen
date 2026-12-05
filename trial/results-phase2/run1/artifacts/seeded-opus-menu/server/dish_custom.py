"""Hand-written rules for Dish: the hooks the generated router calls and the handlers of its custom actions.

Rules kept here:
- the menu price is in whole cents;
- cost (the recipe lines added up), margin (what we keep, as a percentage of the price, two decimals) and lowMargin
  (margin below the 65% floor) are worked out by the server and kept up to date when the price, a recipe line or an
  ingredient's price changes (the helpers below are shared with the DishLine and Ingredient hooks);
- a dish goes on the menu only when its margin is at the floor or above;
- a dish on the menu cannot be deleted.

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
from server.tables.ingredient import ingredients

#: The margin floor, in percent: a dish below it is flagged and may not go on the menu.
FLOOR = Decimal("65")
CENT = Decimal("0.01")


def dec(value: object) -> Decimal:
    """A number as an exact decimal, as it was written (0.1 is 0.1, not its binary neighbour)."""
    return Decimal(str(value))


def check_decimals(value: object, places: int, label: str) -> None:
    """400 when ``value`` has more than ``places`` decimals."""
    if value is None:
        return
    exponent = dec(value).normalize().as_tuple().exponent
    if isinstance(exponent, int) and exponent < -places:
        raise HttpError(400, f"{label} can have at most {places} decimals")


def line_cost(quantity: object, unit_cost: object) -> Decimal:
    """The amount times the ingredient's price, rounded to the cent."""
    return (dec(quantity) * dec(unit_cost)).quantize(CENT, rounding=ROUND_HALF_UP)


def margin_of(price: object, cost: Decimal) -> Decimal:
    """What we keep out of the price, as a percentage of the price, to two decimals."""
    p = dec(price)
    if p <= 0:
        return Decimal("0")
    return ((p - cost) / p * 100).quantize(CENT, rounding=ROUND_HALF_UP)


def recompute_line(conn: Connection, line_id: str) -> str | None:
    """Stores the line's cost from its quantity and its ingredient's current price; answers its dish's id."""
    row = conn.execute(
        sa.select(dish_lines.c.quantity, dish_lines.c.dish_id, ingredients.c.cost_per_unit)
        .select_from(dish_lines.join(ingredients, dish_lines.c.ingredient_id == ingredients.c.id))
        .where(dish_lines.c.id == line_id)
    ).first()
    if row is None:
        return None
    cost = line_cost(row.quantity, row.cost_per_unit)
    conn.execute(sa.update(dish_lines).where(dish_lines.c.id == line_id).values(line_cost=float(cost)))
    return str(row.dish_id)


def recompute_dish(
    conn: Connection, dish_id: str, price: object | None = None, exclude_line_id: str | None = None
) -> None:
    """Stores the dish's cost, margin and lowMargin from its lines (and ``price``, else its stored price)."""
    if price is None:
        found = conn.execute(sa.select(dishes.c.price).where(dishes.c.id == dish_id)).first()
        if found is None:
            return
        price = found.price
    query = sa.select(dish_lines.c.line_cost).where(dish_lines.c.dish_id == dish_id)
    if exclude_line_id is not None:
        query = query.where(dish_lines.c.id != exclude_line_id)
    cost = sum((dec(r.line_cost) for r in conn.execute(query)), Decimal("0")).quantize(CENT, rounding=ROUND_HALF_UP)
    margin = margin_of(price, cost)
    conn.execute(
        sa.update(dishes)
        .where(dishes.c.id == dish_id)
        .values(cost=float(cost), margin=float(margin), low_margin=margin < FLOOR)
    )


def load_dish(conn: Connection, dish_id: str) -> Dish:
    """The dish as stored now."""
    row = conn.execute(sa.select(dishes).where(dishes.c.id == dish_id)).one()
    return Dish.model_validate(row._mapping)


def before_create(input: CreateDish, ctx: HookContext) -> CreateDish:
    """The price is in whole cents. A new dish has no recipe: cost 0, margin 100 (the stored defaults)."""
    check_decimals(input.price, 2, "Menu price (EUR)")
    return input


def before_update(row: Dish, change: Change[UpdateDish], ctx: HookContext) -> None:
    """A new price is in whole cents and gives a new margin straight away."""
    if change.op == "counter":
        return
    price = getattr(change.input, "price", None)
    if price is None:
        return
    check_decimals(price, 2, "Menu price (EUR)")
    recompute_dish(ctx.db, row.id, price=price)


def before_delete(row: Dish, ctx: HookContext) -> None:
    """A dish on the menu stays: take it off the menu first."""
    if row.status == "on-menu":
        raise HttpError(409, "A dish on the menu can't be deleted: take it back to draft or retire it first")


def publish(row: Dish, before: Dish, body: object, ctx: HookContext) -> Dish:
    """Puts the dish on the menu only when its margin is at the 65% floor or above."""
    recompute_dish(ctx.db, row.id)
    fresh = load_dish(ctx.db, row.id)
    if fresh.low_margin:
        raise HttpError(
            409,
            f"The margin of {fresh.name} is {fresh.margin:g}%, below our 65% floor: it can't go on the menu",
        )
    return fresh
