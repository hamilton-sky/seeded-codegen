"""Hand-written rules for DishLine: the hooks the generated router calls and the handlers of its custom actions.

seeded-codegen wrote this stub once and never touches this file again; it is yours to edit. A raised
HttpError(status, message) answers that status with {"error": message}; any other error answers 500. Either way
every write of the request is undone.

hookSets: lineCost. The generated tests assert these fields for presence and type only.
"""

from decimal import ROUND_HALF_UP, Decimal

from sqlalchemy import Connection, select, update

from server.hooks import Change, HookContext
from server.http import HttpError
from server.models.dish_line import CreateDishLine, DishLine, UpdateDishLine
from server.tables.dish import dishes
from server.tables.dish_line import dish_lines
from server.tables.ingredient import ingredients

CENT = Decimal("0.01")
LOW_MARGIN_FLOOR = Decimal(65)


def _decimal(value: float) -> Decimal:
    return Decimal(str(value))


def _cents(value: Decimal) -> Decimal:
    return value.quantize(CENT, rounding=ROUND_HALF_UP)


def _check_quantity(value: float) -> None:
    """Refuses a quantity with more than three decimals."""
    exponent = _decimal(value).as_tuple().exponent
    if isinstance(exponent, int) and -exponent > 3:
        raise HttpError(400, "Quantity (in the ingredient's unit) can have at most 3 decimals")


def _check_refs(conn: Connection, ingredient_id: str | None, dish_id: str | None) -> None:
    """An unknown ingredient or dish is a 400, not a database error."""
    if ingredient_id is not None:
        found = conn.execute(select(ingredients.c.id).where(ingredients.c.id == ingredient_id)).first()
        if found is None:
            raise HttpError(400, "Unknown ingredient")
    if dish_id is not None:
        found = conn.execute(select(dishes.c.id).where(dishes.c.id == dish_id)).first()
        if found is None:
            raise HttpError(400, "Unknown dish")


def _price_line(conn: Connection, line_id: str) -> None:
    """Stores the line cost: quantity times the ingredient's current price, rounded to the cent."""
    line = conn.execute(
        select(dish_lines.c.quantity, dish_lines.c.ingredient_id).where(dish_lines.c.id == line_id)
    ).one()
    cost_per_unit = conn.execute(
        select(ingredients.c.cost_per_unit).where(ingredients.c.id == line.ingredient_id)
    ).scalar_one()
    total = _cents(_decimal(line.quantity) * _decimal(cost_per_unit))
    conn.execute(update(dish_lines).where(dish_lines.c.id == line_id).values(line_cost=float(total)))


def _refresh_dish(conn: Connection, dish_id: str, without_line: str | None = None) -> None:
    """Stores the dish's cost, margin and low-margin flag from its lines (`without_line` is left out)."""
    price = conn.execute(select(dishes.c.price).where(dishes.c.id == dish_id)).scalar_one_or_none()
    if price is None:
        return
    lines = conn.execute(
        select(dish_lines.c.id, dish_lines.c.line_cost).where(dish_lines.c.dish_id == dish_id)
    ).all()
    cost = _cents(sum((_decimal(c) for i, c in lines if i != without_line), Decimal(0)))
    margin = _cents((_decimal(price) - cost) / _decimal(price) * 100)
    conn.execute(
        update(dishes)
        .where(dishes.c.id == dish_id)
        .values(cost=float(cost), margin=float(margin), low_margin=margin < LOW_MARGIN_FLOOR)
    )


def before_create(input: CreateDishLine, ctx: HookContext) -> CreateDishLine:
    """Checks the quantity's decimals and that the ingredient and the dish exist."""
    _check_quantity(input.quantity)
    _check_refs(ctx.db, input.ingredient_id, input.dish_id)
    return input


def after_create(row: DishLine, ctx: HookContext) -> None:
    """Prices the new line and updates its dish's cost, margin and flag."""
    _price_line(ctx.db, row.id)
    _refresh_dish(ctx.db, row.dish_id)


def before_update(row: DishLine, change: Change[UpdateDishLine], ctx: HookContext) -> None:
    """Checks what the change sets: the quantity's decimals, and any ingredient or dish it names."""
    if change.op == "counter":
        return
    sent = change.input.model_dump(exclude_unset=True)
    if "quantity" in sent:
        _check_quantity(sent["quantity"])
    _check_refs(ctx.db, sent.get("ingredient_id"), sent.get("dish_id"))


def after_update(row: DishLine, before: DishLine, ctx: HookContext) -> None:
    """Reprices the line and refreshes its dish (and the dish it left, if it moved)."""
    _price_line(ctx.db, row.id)
    _refresh_dish(ctx.db, row.dish_id)
    if before.dish_id != row.dish_id:
        _refresh_dish(ctx.db, before.dish_id)


def before_delete(row: DishLine, ctx: HookContext) -> None:
    """Refreshes the dish's figures without this line, before the line goes."""
    _refresh_dish(ctx.db, row.dish_id, without_line=row.id)
