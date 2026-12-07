# Hand-written rules for DishLine: the hooks the generated router calls.
# hookSets: lineCost. The line cost is kept in the database and the dish's margin refreshed with it.

from sqlalchemy import select, update

from server.dish_custom import line_cost, refresh_margin, three_decimals
from server.hooks import Change, HookContext, InputChange
from server.http import HttpError
from server.models.dish_line import CreateDishLine, DishLine, UpdateDishLine
from server.tables.dish import dishes
from server.tables.dish_line import dish_lines
from server.tables.ingredient import ingredients


def _require_dish(ctx: HookContext, dish_id: str) -> None:
    if ctx.db.execute(select(dishes.c.id).where(dishes.c.id == dish_id)).first() is None:
        raise HttpError(400, 'Choose a dish that exists')


def _ingredient_cost(ctx: HookContext, ingredient_id: str) -> float:
    cost: float | None = ctx.db.execute(
        select(ingredients.c.cost_per_unit).where(ingredients.c.id == ingredient_id)
    ).scalar_one_or_none()
    if cost is None:
        raise HttpError(400, 'Choose an ingredient that exists')
    return cost


def before_create(input: CreateDishLine, ctx: HookContext) -> CreateDishLine:
    if not three_decimals(input.quantity):
        raise HttpError(400, 'Quantity can have at most 3 decimals, like 0.125')
    _require_dish(ctx, input.dish_id)
    _ingredient_cost(ctx, input.ingredient_id)
    return input


def after_create(row: DishLine, ctx: HookContext) -> None:
    cost = line_cost(row.quantity, _ingredient_cost(ctx, row.ingredient_id))
    ctx.db.execute(update(dish_lines).where(dish_lines.c.id == row.id).values(line_cost=cost))
    refresh_margin(ctx.db, row.dish_id)


def before_update(row: DishLine, change: Change[UpdateDishLine], ctx: HookContext) -> None:
    if not isinstance(change, InputChange):
        return
    inp = change.input
    if inp.quantity is not None and not three_decimals(inp.quantity):
        raise HttpError(400, 'Quantity can have at most 3 decimals, like 0.125')
    if inp.dish_id is not None:
        _require_dish(ctx, inp.dish_id)
    if inp.ingredient_id is not None:
        _ingredient_cost(ctx, inp.ingredient_id)


def after_update(row: DishLine, before: DishLine, ctx: HookContext) -> None:
    cost = line_cost(row.quantity, _ingredient_cost(ctx, row.ingredient_id))
    ctx.db.execute(update(dish_lines).where(dish_lines.c.id == row.id).values(line_cost=cost))
    refresh_margin(ctx.db, row.dish_id)
    if before.dish_id != row.dish_id:
        refresh_margin(ctx.db, before.dish_id)


def before_delete(row: DishLine, ctx: HookContext) -> None:
    # The line is still in the table here, so its margin is worked out without it.
    refresh_margin(ctx.db, row.dish_id, skip_line=row.id)
