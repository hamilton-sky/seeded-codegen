"""Hand-written rules for Dish: the hooks the generated router calls and the handlers of its custom actions.

seeded-codegen wrote this stub once and never touches this file again; it is yours to edit. A raised
HttpError(status, message) answers that status with {"error": message}; any other error answers 500. Either way
every write of the request is undone.

hookSets: cost, margin, lowMargin. The generated tests assert these fields for presence and type only.
"""

from decimal import ROUND_HALF_UP, Decimal

from sqlalchemy import Connection, select, update

from server.hooks import Change, HookContext
from server.http import HttpError
from server.models.dish import CreateDish, Dish, UpdateDish
from server.tables.dish import dishes
from server.tables.dish_line import dish_lines

CENT = Decimal("0.01")
LOW_MARGIN_FLOOR = Decimal(65)


def _decimal(value: float) -> Decimal:
    return Decimal(str(value))


def _cents(value: Decimal) -> Decimal:
    return value.quantize(CENT, rounding=ROUND_HALF_UP)


def _check_cents(value: float, label: str) -> None:
    """Refuses an amount with more than two decimals (whole cents)."""
    exponent = _decimal(value).as_tuple().exponent
    if isinstance(exponent, int) and -exponent > 2:
        raise HttpError(400, f"{label} can have at most 2 decimals")


def _refresh(conn: Connection, dish_id: str, price: float) -> None:
    """Stores the dish's cost, margin and low-margin flag from its recipe lines and the given menu price."""
    lines = conn.execute(select(dish_lines.c.line_cost).where(dish_lines.c.dish_id == dish_id)).scalars().all()
    cost = _cents(sum((_decimal(line_cost) for line_cost in lines), Decimal(0)))
    margin = _cents((_decimal(price) - cost) / _decimal(price) * 100)
    conn.execute(
        update(dishes)
        .where(dishes.c.id == dish_id)
        .values(cost=float(cost), margin=float(margin), low_margin=margin < LOW_MARGIN_FLOOR)
    )


def before_create(input: CreateDish, ctx: HookContext) -> CreateDish:
    """Refuses a price with more than two decimals. Cost, margin and the flag start at their defaults (no lines yet)."""
    _check_cents(input.price, "Menu price (EUR)")
    return input


def before_update(row: Dish, change: Change[UpdateDish], ctx: HookContext) -> None:
    """A new price moves the margin straight away: the figures are stored for the price the change sets."""
    if change.op == "counter":
        return
    sent = change.input.model_dump(exclude_unset=True)
    if "price" in sent:
        _check_cents(sent["price"], "Menu price (EUR)")
        _refresh(ctx.db, row.id, sent["price"])


def before_delete(row: Dish, ctx: HookContext) -> None:
    """A dish on the menu is never deleted. Any other dish goes with its recipe (the database cascades the lines)."""
    if row.status == "on-menu":
        raise HttpError(409, "A dish on the menu can't be deleted: take it off the menu first")


def publish(row: Dish, before: Dish, body: object, ctx: HookContext) -> Dish:
    """Putting a dish on the menu needs a margin at or above the 65% floor (the recipe guard is checked before this)."""
    if row.low_margin:
        raise HttpError(
            409,
            f"Its margin is {row.margin:.2f}%, below the 65% floor: raise the price or change the recipe first",
        )
    return row
