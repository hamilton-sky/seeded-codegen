"""Hand-written rules for Ingredient: its price in whole cents, and a price or name change re-costs every recipe line that uses it."""

from decimal import ROUND_HALF_UP, Decimal

import sqlalchemy as sa
from sqlalchemy import Connection

from server.hooks import Change, HookContext, InputChange
from server.http import HttpError
from server.models.ingredient import CreateIngredient, Ingredient, UpdateIngredient
from server.tables.dish import dishes
from server.tables.dish_line import dish_lines

CENT = Decimal('0.01')
MARGIN_FLOOR = Decimal(65)


def _dec(value: float) -> Decimal:
    """A float as the decimal it was written as."""
    return Decimal(repr(float(value)))


def _check_cost(value: float) -> None:
    exponent = _dec(value).as_tuple().exponent
    if isinstance(exponent, int) and exponent < -2:
        raise HttpError(400, 'Cost per unit (€) can have at most 2 decimals')


def _settle_line(conn: Connection, line_id: str, quantity: float, name: str, cost_per_unit: float) -> None:
    """Stores the line's ingredient name and its cost: quantity times the price, rounded to the cent."""
    cost = (_dec(quantity) * _dec(cost_per_unit)).quantize(CENT, rounding=ROUND_HALF_UP)
    conn.execute(
        sa.update(dish_lines)
        .where(dish_lines.c.id == line_id)
        .values(ingredient_name=name, line_cost=float(cost))
    )


def _refresh_dish(conn: Connection, dish_id: str) -> None:
    """Stores the dish's cost (its lines added up), margin and low-margin flag."""
    price_row = conn.execute(sa.select(dishes.c.price).where(dishes.c.id == dish_id)).first()
    if price_row is None:
        return
    stmt = sa.select(dish_lines.c.line_cost).where(dish_lines.c.dish_id == dish_id)
    cost = sum((_dec(c) for c in conn.execute(stmt).scalars().all()), Decimal(0)).quantize(CENT)
    p = _dec(price_row.price)
    margin = ((p - cost) / p * 100).quantize(CENT, rounding=ROUND_HALF_UP)
    conn.execute(
        sa.update(dishes)
        .where(dishes.c.id == dish_id)
        .values(cost=float(cost), margin=float(margin), low_margin=bool(margin < MARGIN_FLOOR))
    )


def before_create(input: CreateIngredient, ctx: HookContext) -> CreateIngredient:
    _check_cost(input.cost_per_unit)
    return input


def before_update(row: Ingredient, change: Change[UpdateIngredient], ctx: HookContext) -> None:
    if isinstance(change, InputChange) and change.input.cost_per_unit is not None:
        _check_cost(change.input.cost_per_unit)


def after_update(row: Ingredient, before: Ingredient, ctx: HookContext) -> None:
    lines = ctx.db.execute(
        sa.select(dish_lines.c.id, dish_lines.c.quantity, dish_lines.c.dish_id).where(
            dish_lines.c.ingredient_id == row.id
        )
    ).all()
    dish_ids: set[str] = set()
    for line in lines:
        _settle_line(ctx.db, line.id, line.quantity, row.name, row.cost_per_unit)
        dish_ids.add(line.dish_id)
    for dish_id in dish_ids:
        _refresh_dish(ctx.db, dish_id)
