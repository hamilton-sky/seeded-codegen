"""Hand-written rules for DishLine: each line's cost from its ingredient's price, the dish totals it feeds, and the quantity and reference rules."""

from decimal import ROUND_HALF_UP, Decimal

import sqlalchemy as sa
from sqlalchemy import Connection

from server.hooks import Change, HookContext, InputChange
from server.http import HttpError
from server.models.dish_line import CreateDishLine, DishLine, UpdateDishLine
from server.tables.dish import dishes
from server.tables.dish_line import dish_lines
from server.tables.ingredient import ingredients

CENT = Decimal('0.01')
MARGIN_FLOOR = Decimal(65)


def _dec(value: float) -> Decimal:
    """A float as the decimal it was written as (0.125 is 0.125)."""
    return Decimal(repr(float(value)))


def _check_quantity(value: float) -> None:
    exponent = _dec(value).as_tuple().exponent
    if isinstance(exponent, int) and exponent < -3:
        raise HttpError(400, 'Quantity can have at most 3 decimals')


def _require_dish(conn: Connection, dish_id: str) -> None:
    if conn.execute(sa.select(dishes.c.id).where(dishes.c.id == dish_id)).first() is None:
        raise HttpError(400, 'Choose a dish that exists')


def _require_ingredient(conn: Connection, ingredient_id: str) -> None:
    if conn.execute(sa.select(ingredients.c.id).where(ingredients.c.id == ingredient_id)).first() is None:
        raise HttpError(400, 'Choose an ingredient that exists')


def _settle_line(conn: Connection, line_id: str, quantity: float, ingredient_id: str) -> None:
    """Stores the line's ingredient name and its cost: quantity times the ingredient's price, rounded to the cent."""
    ing = conn.execute(
        sa.select(ingredients.c.name, ingredients.c.cost_per_unit).where(ingredients.c.id == ingredient_id)
    ).one()
    cost = (_dec(quantity) * _dec(ing.cost_per_unit)).quantize(CENT, rounding=ROUND_HALF_UP)
    conn.execute(
        sa.update(dish_lines)
        .where(dish_lines.c.id == line_id)
        .values(ingredient_name=ing.name, line_cost=float(cost))
    )


def _refresh_dish(conn: Connection, dish_id: str, exclude_line: str | None = None) -> None:
    """Stores the dish's cost (its lines added up, optionally without one line), margin and low-margin flag."""
    price_row = conn.execute(sa.select(dishes.c.price).where(dishes.c.id == dish_id)).first()
    if price_row is None:
        return
    stmt = sa.select(dish_lines.c.line_cost).where(dish_lines.c.dish_id == dish_id)
    if exclude_line is not None:
        stmt = stmt.where(dish_lines.c.id != exclude_line)
    cost = sum((_dec(c) for c in conn.execute(stmt).scalars().all()), Decimal(0)).quantize(CENT)
    p = _dec(price_row.price)
    margin = ((p - cost) / p * 100).quantize(CENT, rounding=ROUND_HALF_UP)
    conn.execute(
        sa.update(dishes)
        .where(dishes.c.id == dish_id)
        .values(cost=float(cost), margin=float(margin), low_margin=bool(margin < MARGIN_FLOOR))
    )


def before_create(input: CreateDishLine, ctx: HookContext) -> CreateDishLine:
    _check_quantity(input.quantity)
    _require_dish(ctx.db, input.dish_id)
    _require_ingredient(ctx.db, input.ingredient_id)
    return input


def after_create(row: DishLine, ctx: HookContext) -> None:
    _settle_line(ctx.db, row.id, row.quantity, row.ingredient_id)
    _refresh_dish(ctx.db, row.dish_id)


def before_update(row: DishLine, change: Change[UpdateDishLine], ctx: HookContext) -> None:
    if isinstance(change, InputChange):
        if change.input.quantity is not None:
            _check_quantity(change.input.quantity)
        if change.input.dish_id is not None:
            _require_dish(ctx.db, change.input.dish_id)
        if change.input.ingredient_id is not None:
            _require_ingredient(ctx.db, change.input.ingredient_id)


def after_update(row: DishLine, before: DishLine, ctx: HookContext) -> None:
    _settle_line(ctx.db, row.id, row.quantity, row.ingredient_id)
    _refresh_dish(ctx.db, row.dish_id)
    if before.dish_id != row.dish_id:
        _refresh_dish(ctx.db, before.dish_id)


def before_delete(row: DishLine, ctx: HookContext) -> None:
    # The delete runs after this hook, so the dish's totals leave this line out now.
    _refresh_dish(ctx.db, row.dish_id, exclude_line=row.id)
