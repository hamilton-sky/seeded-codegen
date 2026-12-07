"""Hand-written rules for Dish: the hooks the generated router calls and the handlers of its custom actions.

What the spec cannot say, kept here:
- the menu price is in whole cents (at most 2 decimals): 400;
- cost (the recipe lines added up), margin ((price - cost) / price, as a percentage rounded to 2 decimals) and
  lowMargin (margin below the 65% floor) are worked out by the server and kept current whenever the price, a line or
  an ingredient's price changes (recompute_dish, shared with the DishLine and Ingredient hooks);
- a dish on the menu cannot be deleted: 409;
- a dish whose margin is below the floor cannot be put on the menu: 409 (the empty-recipe rule is the spec's guard).

hookSets: cost, margin, lowMargin.
"""

from decimal import ROUND_HALF_UP, Decimal

from sqlalchemy import Connection, func, select, update

from server.hooks import Change, HookContext
from server.http import HttpError
from server.models.dish import CreateDish, Dish, UpdateDish
from server.tables.dish import dishes
from server.tables.dish_line import dish_lines

#: Our floor: a dish whose margin is below this percentage is flagged and may not go on the menu.
MARGIN_FLOOR = Decimal(65)

CENT = Decimal("0.01")


def dec(value: float) -> Decimal:
    """A float as the decimal it was written as (0.1 is 0.1, not 0.1000000000000000055...)."""
    return Decimal(repr(float(value)))


def decimals_ok(value: float | None, places: int) -> bool:
    """True when the number has at most `places` decimals."""
    if value is None:
        return True
    exponent = dec(value).normalize().as_tuple().exponent
    return not isinstance(exponent, int) or exponent >= -places


def to_cents(value: Decimal) -> Decimal:
    """Rounded to the cent, half up."""
    return value.quantize(CENT, rounding=ROUND_HALF_UP)


def figures(price: float, cost: Decimal) -> tuple[float, float, bool]:
    """(cost, margin, lowMargin) for a price and a cost."""
    p = dec(price)
    margin = ((p - cost) / p * 100).quantize(CENT, rounding=ROUND_HALF_UP) if p > 0 else Decimal(100)
    return float(cost), float(margin), margin < MARGIN_FLOOR


def recompute_dish(
    conn: Connection, dish_id: str, *, price: float | None = None, exclude_line_id: str | None = None
) -> None:
    """
    Stores a dish's cost, margin and lowMargin from its lines' stored lineCost. `price` overrides the stored price (a
    PATCH about to write it); `exclude_line_id` leaves out a line about to be deleted.
    """
    stored = conn.execute(select(dishes.c.price).where(dishes.c.id == dish_id)).first()
    if stored is None:
        return
    query = select(dish_lines.c.line_cost).where(dish_lines.c.dish_id == dish_id)
    if exclude_line_id is not None:
        query = query.where(dish_lines.c.id != exclude_line_id)
    cost = sum((dec(c) for (c,) in conn.execute(query).all()), Decimal(0))
    cost_f, margin_f, low = figures(price if price is not None else stored[0], to_cents(cost))
    conn.execute(update(dishes).where(dishes.c.id == dish_id).values(cost=cost_f, margin=margin_f, low_margin=low))


def _load(conn: Connection, dish_id: str) -> Dish:
    return Dish.model_validate(conn.execute(select(dishes).where(dishes.c.id == dish_id)).one()._mapping)


def _check_price(price: float | None) -> None:
    if not decimals_ok(price, 2):
        raise HttpError(400, "Menu price (EUR) can have at most 2 decimals")


def before_create(input: CreateDish, ctx: HookContext) -> CreateDish:
    """A new dish has no recipe yet: cost 0, margin 100 (the column defaults). Only the price's cents are checked."""
    _check_price(input.price)
    return input


def before_update(row: Dish, change: Change[UpdateDish], ctx: HookContext) -> None:
    """A new price is checked for cents and the margin is worked out again with it."""
    if change.op == "counter":
        return
    price = change.input.price
    if price is None:
        return
    _check_price(price)
    recompute_dish(ctx.db, row.id, price=price)


def before_delete(row: Dish, ctx: HookContext) -> None:
    """A dish on the menu stays: take it off (retire or rework) first."""
    current = ctx.db.execute(select(dishes.c.status).where(dishes.c.id == row.id)).scalar_one_or_none()
    if (current or row.status) == "on-menu":
        raise HttpError(409, "A dish on the menu can't be deleted: take it off the menu first")


def publish(row: Dish, before: Dish, body: object, ctx: HookContext) -> Dish:
    """Puts the dish on the menu only when it has a recipe and its margin is at or above the floor."""
    recompute_dish(ctx.db, row.id)
    fresh = _load(ctx.db, row.id)
    count = ctx.db.execute(
        select(func.count()).select_from(dish_lines).where(dish_lines.c.dish_id == row.id)
    ).scalar_one()
    if count == 0:
        raise HttpError(409, "Add at least one recipe line before putting the dish on the menu")
    if fresh.low_margin:
        raise HttpError(
            409,
            f"The margin is {dec(fresh.margin)}%, below our 65% floor: raise the price or lower the cost first",
        )
    return fresh
