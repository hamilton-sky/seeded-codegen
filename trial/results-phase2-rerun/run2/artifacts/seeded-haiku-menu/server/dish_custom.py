'''Hand-written rules for Dish: the hooks the generated router calls and the handlers of its custom actions.

seeded-codegen wrote this stub once and never touches this file again; it is yours to edit. A raised
HttpError(status, message) answers that status with {'error': message}; any other error answers 500. Either way
every write of the request is undone.

hookSets: margin, lowMargin. The generated tests assert these fields for presence and type only.
'''

from decimal import ROUND_HALF_UP, Decimal

from sqlalchemy import Connection, func, select, update

from server.hooks import Change, HookContext
from server.http import HttpError
from server.models.dish import CreateDish, Dish, UpdateDish
from server.tables.dish import dishes
from server.tables.dish_line import dish_lines
from server.tables.ingredient import ingredients

# A dish whose margin is below this percentage is flagged, and may not go on the menu.
MARGIN_FLOOR = 65


def cents(value: float) -> float:
    '''An amount of euros rounded half up to the cent.'''
    return float(Decimal(repr(value)).quantize(Decimal('0.01'), rounding=ROUND_HALF_UP))


def cost_of_line(quantity: float, cost_per_unit: float) -> float:
    '''A recipe line's cost: the amount times the ingredient's price, rounded to the cent.'''
    product = Decimal(repr(quantity)) * Decimal(repr(cost_per_unit))
    return float(product.quantize(Decimal('0.01'), rounding=ROUND_HALF_UP))


def margin_of(price: float, cost: float) -> float:
    '''What is kept out of the price, as a percentage of the price, rounded to two decimals.'''
    p = Decimal(repr(price))
    margin = (p - Decimal(repr(cost))) * 100 / p
    return float(margin.quantize(Decimal('0.01'), rounding=ROUND_HALF_UP))


def price_line(conn: Connection, line_id: str, quantity: float, ingredient_id: str) -> None:
    '''Stores a recipe line's cost from the ingredient's current price.'''
    cost_per_unit = conn.execute(
        select(ingredients.c.cost_per_unit).where(ingredients.c.id == ingredient_id)
    ).scalar_one_or_none()
    cost = cost_of_line(quantity, cost_per_unit) if cost_per_unit is not None else 0.0
    conn.execute(update(dish_lines).where(dish_lines.c.id == line_id).values(line_cost=cost))


def recalc_dish(
    conn: Connection,
    dish_id: str,
    price: float | None = None,
    exclude_line_id: str | None = None,
) -> None:
    '''Stores a dish's margin and its low-margin flag from its recipe's stored line costs.'''
    if price is None:
        price = conn.execute(select(dishes.c.price).where(dishes.c.id == dish_id)).scalar_one_or_none()
        if price is None:
            return
    total = select(func.coalesce(func.sum(dish_lines.c.line_cost), 0.0)).where(dish_lines.c.dish_id == dish_id)
    if exclude_line_id is not None:
        total = total.where(dish_lines.c.id != exclude_line_id)
    cost = cents(float(conn.execute(total).scalar_one()))
    margin = margin_of(float(price), cost)
    conn.execute(
        update(dishes)
        .where(dishes.c.id == dish_id)
        .values(margin=margin, low_margin=margin < MARGIN_FLOOR)
    )


def before_create(input: CreateDish, ctx: HookContext) -> CreateDish:
    '''Runs on POST /dishes before the insert: the new dish starts with an empty recipe, so its margin is 100.'''
    return input


def before_update(row: Dish, change: Change[UpdateDish], ctx: HookContext) -> None:
    '''Runs on PATCH /dishes/:id before the write: a new price changes the margin, so it is worked out here.'''
    if change.op == 'counter':
        return
    price = change.input.price
    if price is not None:
        recalc_dish(ctx.db, row.id, price=price)


def before_delete(row: Dish, ctx: HookContext) -> None:
    '''Runs on DELETE /dishes/:id before the delete: a dish on the menu is not deleted.'''
    if row.status == 'on-menu':
        raise HttpError(409, 'A dish on the menu can not be deleted: take it off the menu first')


def publish(row: Dish, before: Dish, body: object, ctx: HookContext) -> Dish:
    '''Runs after the move to on-menu, in the same transaction: a dish below the margin floor is refused.'''
    if row.low_margin:
        raise HttpError(
            409,
            f'A dish with a margin below {MARGIN_FLOOR}% can not go on the menu: its margin is {row.margin:g}%',
        )
    return row
