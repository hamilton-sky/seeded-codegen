"""Hand-written rules for Ingredient: the hooks the generated router calls and the handlers of its custom actions.

seeded-codegen wrote this stub once and never touches this file again; it is yours to edit. A raised
HttpError(status, message) answers that status with {"error": message}; any other error answers 500. Either way
every write of the request is undone.

hookSets is not declared: the generated tests treat every server-set and defaulted field as one a hook may change.
"""

from decimal import ROUND_HALF_UP, Decimal

from sqlalchemy import Connection, select, update

from server.hooks import Change, HookContext
from server.http import HttpError
from server.models.ingredient import CreateIngredient, Ingredient, UpdateIngredient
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


def _price_line(conn: Connection, line_id: str, cost_per_unit: float) -> str:
    """Stores the line cost at the new price, rounded to the cent; returns the dish the line belongs to."""
    line = conn.execute(select(dish_lines.c.quantity, dish_lines.c.dish_id).where(dish_lines.c.id == line_id)).one()
    total = _cents(_decimal(line.quantity) * _decimal(cost_per_unit))
    conn.execute(update(dish_lines).where(dish_lines.c.id == line_id).values(line_cost=float(total)))
    return str(line.dish_id)


def _refresh_dish(conn: Connection, dish_id: str) -> None:
    """Stores the dish's cost, margin and low-margin flag from its lines."""
    price = conn.execute(select(dishes.c.price).where(dishes.c.id == dish_id)).scalar_one_or_none()
    if price is None:
        return
    lines = conn.execute(select(dish_lines.c.line_cost).where(dish_lines.c.dish_id == dish_id)).scalars().all()
    cost = _cents(sum((_decimal(c) for c in lines), Decimal(0)))
    margin = _cents((_decimal(price) - cost) / _decimal(price) * 100)
    conn.execute(
        update(dishes)
        .where(dishes.c.id == dish_id)
        .values(cost=float(cost), margin=float(margin), low_margin=margin < LOW_MARGIN_FLOOR)
    )


def before_create(input: CreateIngredient, ctx: HookContext) -> CreateIngredient:
    """Refuses a cost with more than two decimals."""
    _check_cents(input.cost_per_unit, "Cost per unit (EUR)")
    return input


def before_update(row: Ingredient, change: Change[UpdateIngredient], ctx: HookContext) -> None:
    """Refuses a cost with more than two decimals."""
    if change.op == "counter":
        return
    sent = change.input.model_dump(exclude_unset=True)
    if "cost_per_unit" in sent:
        _check_cents(sent["cost_per_unit"], "Cost per unit (EUR)")


def after_update(row: Ingredient, before: Ingredient, ctx: HookContext) -> None:
    """A new price reprices every recipe line that uses the ingredient, and their dishes straight away."""
    lines = ctx.db.execute(select(dish_lines.c.id).where(dish_lines.c.ingredient_id == row.id)).scalars().all()
    dish_ids = {_price_line(ctx.db, line_id, row.cost_per_unit) for line_id in lines}
    for dish_id in dish_ids:
        _refresh_dish(ctx.db, dish_id)
