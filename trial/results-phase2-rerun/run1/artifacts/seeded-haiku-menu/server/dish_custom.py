# Hand-written rules for Dish: the hooks the generated router calls and the publish effect.
# hookSets: margin, lowMargin. The margin is kept in the database from the price and the recipe's line costs:
# every write that changes either one refreshes it in the same transaction.

from decimal import ROUND_HALF_UP, Decimal

from sqlalchemy import Connection, select, update

from server.hooks import Change, HookContext, InputChange
from server.http import HttpError
from server.models.dish import CreateDish, Dish, UpdateDish
from server.tables.dish import dishes
from server.tables.dish_line import dish_lines

# A dish whose margin is below this many percent of its price may not go on the menu.
MARGIN_FLOOR = 65

_CENT = Decimal('0.01')


def whole_cents(value: float) -> bool:
    scaled = Decimal(repr(float(value))) * 100
    return scaled == scaled.to_integral_value()


def three_decimals(value: float) -> bool:
    scaled = Decimal(repr(float(value))) * 1000
    return scaled == scaled.to_integral_value()


def line_cost(quantity: float, cost_per_unit: float) -> float:
    # A recipe line's cost: quantity times the ingredient's price per unit, rounded half up to the cent.
    total = Decimal(repr(float(quantity))) * Decimal(repr(float(cost_per_unit)))
    return float(total.quantize(_CENT, rounding=ROUND_HALF_UP))


def margin_of(price: float, cost: Decimal) -> float:
    # What we keep out of the price, as a percentage of the price, rounded half up to two decimals.
    p = Decimal(repr(float(price)))
    return float(((p - cost) * 100 / p).quantize(_CENT, rounding=ROUND_HALF_UP))


def refresh_margin(conn: Connection, dish_id: str, *, price: float | None = None, skip_line: str | None = None) -> float:
    # Stores the dish's margin and low-margin flag from its lines' costs. skip_line leaves one line out (a delete).
    if price is None:
        price = conn.execute(select(dishes.c.price).where(dishes.c.id == dish_id)).scalar_one()
    lines = select(dish_lines.c.line_cost).where(dish_lines.c.dish_id == dish_id)
    if skip_line is not None:
        lines = lines.where(dish_lines.c.id != skip_line)
    cost = sum((Decimal(repr(float(v))) for v in conn.execute(lines).scalars()), Decimal(0))
    margin = margin_of(price, cost)
    conn.execute(update(dishes).where(dishes.c.id == dish_id).values(margin=margin, low_margin=margin < MARGIN_FLOOR))
    return margin


def before_create(input: CreateDish, ctx: HookContext) -> CreateDish:
    if not whole_cents(input.price):
        raise HttpError(400, 'Menu price (€) must be a whole number of cents, like 12.50')
    return input


def before_update(row: Dish, change: Change[UpdateDish], ctx: HookContext) -> None:
    if not isinstance(change, InputChange):
        return
    price = change.input.price
    if price is None:
        return
    if not whole_cents(price):
        raise HttpError(400, 'Menu price (€) must be a whole number of cents, like 12.50')
    # The generated write does not touch margin or lowMargin, so refreshing them here, in the same transaction, is safe.
    refresh_margin(ctx.db, row.id, price=price)


def before_delete(row: Dish, ctx: HookContext) -> None:
    if row.status == 'on-menu':
        raise HttpError(409, 'A dish on the menu cannot be deleted: take it off the menu first')


def publish(row: Dish, before: Dish, body: object, ctx: HookContext) -> Dish:
    # draft -> on-menu: refused (and undone) while the margin is below the floor. The empty-recipe guard runs first.
    margin = refresh_margin(ctx.db, row.id)
    if margin < MARGIN_FLOOR:
        raise HttpError(409, f'The margin is {margin:.2f}%, below our {MARGIN_FLOOR}% floor: the dish cannot go on the menu')
    return row.model_copy(update={'margin': margin, 'low_margin': False})
