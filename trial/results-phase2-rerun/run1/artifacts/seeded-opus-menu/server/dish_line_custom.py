"""Hand-written rules for DishLine: the hooks the generated router calls and the handlers of its custom actions.

What the spec cannot say, kept here:
- the quantity has at most 3 decimals (0.125 kilo): 400;
- the dish and the ingredient must exist: 400;
- lineCost is the quantity times the ingredient's price, rounded to the cent, and ingredientName names the line;
- every write of a line works its dish's cost, margin and lowMargin out again.

hookSets: lineCost.
"""

from sqlalchemy import Connection, select, update

from server.dish_custom import dec, decimals_ok, recompute_dish, to_cents
from server.hooks import Change, HookContext
from server.http import HttpError
from server.models.dish_line import CreateDishLine, DishLine, UpdateDishLine
from server.tables.dish import dishes
from server.tables.dish_line import dish_lines
from server.tables.ingredient import ingredients


def line_cost(quantity: float, cost_per_unit: float) -> float:
    """The amount times the ingredient's price, rounded to the cent (half up)."""
    return float(to_cents(dec(quantity) * dec(cost_per_unit)))


def settle_line(conn: Connection, line_id: str) -> str | None:
    """Stores a line's lineCost and ingredientName from its ingredient; answers its dish's id."""
    line = conn.execute(select(dish_lines).where(dish_lines.c.id == line_id)).first()
    if line is None:
        return None
    ing = conn.execute(
        select(ingredients.c.name, ingredients.c.cost_per_unit).where(ingredients.c.id == line.ingredient_id)
    ).first()
    if ing is not None:
        conn.execute(
            update(dish_lines)
            .where(dish_lines.c.id == line_id)
            .values(line_cost=line_cost(line.quantity, ing.cost_per_unit), ingredient_name=ing.name)
        )
    return line.dish_id


def _check_quantity(quantity: float | None) -> None:
    if not decimals_ok(quantity, 3):
        raise HttpError(400, "Quantity (in the ingredient's unit) can have at most 3 decimals")


def _check_dish(conn: Connection, dish_id: str | None) -> None:
    if dish_id is not None and conn.execute(select(dishes.c.id).where(dishes.c.id == dish_id)).first() is None:
        raise HttpError(400, "Choose a dish that exists")


def _check_ingredient(conn: Connection, ingredient_id: str | None) -> None:
    if ingredient_id is not None and (
        conn.execute(select(ingredients.c.id).where(ingredients.c.id == ingredient_id)).first() is None
    ):
        raise HttpError(400, "Choose an ingredient that exists")


def before_create(input: CreateDishLine, ctx: HookContext) -> CreateDishLine:
    """Checks the quantity's decimals and that the dish and the ingredient exist."""
    _check_quantity(input.quantity)
    _check_dish(ctx.db, input.dish_id)
    _check_ingredient(ctx.db, input.ingredient_id)
    return input


def after_create(row: DishLine, ctx: HookContext) -> None:
    """Prices the new line and works its dish out again."""
    dish_id = settle_line(ctx.db, row.id)
    if dish_id is not None:
        recompute_dish(ctx.db, dish_id)


def before_update(row: DishLine, change: Change[UpdateDishLine], ctx: HookContext) -> None:
    """Checks the quantity's decimals and that a new dish or ingredient exists."""
    if change.op == "counter":
        return
    _check_quantity(change.input.quantity)
    _check_dish(ctx.db, change.input.dish_id)
    _check_ingredient(ctx.db, change.input.ingredient_id)


def after_update(row: DishLine, before: DishLine, ctx: HookContext) -> None:
    """Prices the line again and works out its dish (and the dish it left, if it moved)."""
    dish_id = settle_line(ctx.db, row.id)
    if dish_id is not None:
        recompute_dish(ctx.db, dish_id)
    if before.dish_id != row.dish_id:
        recompute_dish(ctx.db, before.dish_id)


def before_delete(row: DishLine, ctx: HookContext) -> None:
    """Works the dish out without this line (the delete follows in the same transaction)."""
    recompute_dish(ctx.db, row.dish_id, exclude_line_id=row.id)
