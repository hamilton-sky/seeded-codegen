"""The three resources: ingredients, dishes (with their moves and recipe) and recipe lines."""

import math
from collections.abc import Iterator
from decimal import Decimal
from typing import Annotated, Any, TypeVar
from uuid import uuid4

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from pydantic import BaseModel, ValidationError
from sqlalchemy import select
from sqlalchemy.orm import Session

from server.models import Dish, DishLine, Ingredient
from server.schemas import (
    MARGIN_FLOOR,
    SECTIONS,
    STATUSES,
    UNITS,
    DishIn,
    DishLineIn,
    IngredientIn,
    line_cost_cents,
    margin_percent,
)

ingredients_router = APIRouter()
dishes_router = APIRouter()
dish_lines_router = APIRouter()

M = TypeVar("M", bound=BaseModel)


def get_db(request: Request) -> Iterator[Session]:
    with Session(request.app.state.engine) as session:
        yield session


Db = Annotated[Session, Depends(get_db)]


# ----- request helpers -------------------------------------------------------------------


async def read_body(request: Request) -> dict[str, Any]:
    try:
        data: object = await request.json()
    except ValueError as exc:
        raise HTTPException(400, "the body must be JSON") from exc
    if not isinstance(data, dict):
        raise HTTPException(400, "the body must be a JSON object")
    return data


def check(model: type[M], data: dict[str, Any]) -> M:
    try:
        return model.model_validate(data)
    except ValidationError as exc:
        first = exc.errors()[0]
        where = ".".join(str(part) for part in first["loc"])
        message = f"{where}: {first['msg']}" if where else first["msg"]
        raise HTTPException(400, message) from exc


def opt(request: Request, key: str) -> str | None:
    value = request.query_params.get(key)
    return value if value else None


def choice_param(request: Request, key: str, choices: tuple[str, ...]) -> str | None:
    value = opt(request, key)
    if value is not None and value not in choices:
        raise HTTPException(400, f"{key} must be one of {', '.join(choices)}")
    return value


def bool_param(request: Request, key: str) -> bool | None:
    value = opt(request, key)
    if value is None:
        return None
    if value not in ("true", "false"):
        raise HTTPException(400, f"{key} must be true or false")
    return value == "true"


def number_param(request: Request, key: str) -> float | None:
    value = opt(request, key)
    if value is None:
        return None
    try:
        number = float(value)
    except ValueError as exc:
        raise HTTPException(400, f"{key} must be a number") from exc
    if not math.isfinite(number):
        raise HTTPException(400, f"{key} must be a number")
    return number


def cents_of(value: float) -> int:
    """A money amount already checked to whole cents, as cents."""
    return int(Decimal(repr(value)) * 100)


def quantity_of(value: float) -> int:
    """A quantity already checked to three decimals, as thousandths."""
    return int(Decimal(repr(value)) * 1000)


# ----- lookups and serialisation -----------------------------------------------------------


def ingredient_or_404(db: Session, ingredient_id: str) -> Ingredient:
    row = db.get(Ingredient, ingredient_id)
    if row is None:
        raise HTTPException(404, "no such ingredient")
    return row


def dish_or_404(db: Session, dish_id: str) -> Dish:
    row = db.get(Dish, dish_id)
    if row is None:
        raise HTTPException(404, "no such dish")
    return row


def line_or_404(db: Session, line_id: str) -> DishLine:
    row = db.get(DishLine, line_id)
    if row is None:
        raise HTTPException(404, "no such recipe line")
    return row


def ingredient_costs(db: Session) -> dict[str, int]:
    return {row.id: row.cost_cents for row in db.scalars(select(Ingredient))}


def dish_totals(db: Session) -> dict[str, tuple[int, int]]:
    """Per dish: its cost in cents and its number of recipe lines."""
    costs = ingredient_costs(db)
    totals: dict[str, tuple[int, int]] = {}
    for line in db.scalars(select(DishLine)):
        total, count = totals.get(line.dish_id, (0, 0))
        cost = line_cost_cents(line.quantity_milli, costs.get(line.ingredient_id, 0))
        totals[line.dish_id] = (total + cost, count + 1)
    return totals


def ingredient_out(row: Ingredient) -> dict[str, Any]:
    return {
        "id": row.id,
        "name": row.name,
        "unit": row.unit,
        "costPerUnit": row.cost_cents / 100,
    }


def dish_out(row: Dish, totals: dict[str, tuple[int, int]]) -> dict[str, Any]:
    cost, count = totals.get(row.id, (0, 0))
    margin = margin_percent(row.price_cents, cost)
    return {
        "id": row.id,
        "name": row.name,
        "section": row.section,
        "price": row.price_cents / 100,
        "cost": cost / 100,
        "margin": margin,
        "lowMargin": margin < MARGIN_FLOOR,
        "lineCount": count,
        "status": row.status,
    }


def line_out(row: DishLine, costs: dict[str, int]) -> dict[str, Any]:
    cost = line_cost_cents(row.quantity_milli, costs.get(row.ingredient_id, 0))
    return {
        "id": row.id,
        "dishId": row.dish_id,
        "ingredientId": row.ingredient_id,
        "quantity": row.quantity_milli / 1000,
        "lineCost": cost / 100,
    }


# ----- ingredients -------------------------------------------------------------------------


@ingredients_router.get("/ingredients")
def list_ingredients(request: Request, db: Db) -> list[dict[str, Any]]:
    unit = choice_param(request, "unit", UNITS)
    q = opt(request, "q")
    stmt = select(Ingredient).order_by(Ingredient.name)
    if unit is not None:
        stmt = stmt.where(Ingredient.unit == unit)
    rows = db.scalars(stmt).all()
    if q is not None:
        rows = [row for row in rows if q.lower() in row.name.lower()]
    return [ingredient_out(row) for row in rows]


@ingredients_router.post("/ingredients", status_code=201)
async def create_ingredient(request: Request, db: Db) -> dict[str, Any]:
    data = check(IngredientIn, await read_body(request))
    if db.scalar(select(Ingredient.id).where(Ingredient.name == data.name)) is not None:
        raise HTTPException(409, "an ingredient with this name already exists")
    row = Ingredient(
        id=str(uuid4()),
        name=data.name,
        unit=data.unit,
        cost_cents=cents_of(data.costPerUnit),
    )
    db.add(row)
    db.commit()
    return ingredient_out(row)


@ingredients_router.get("/ingredients/{ingredient_id}")
def get_ingredient(ingredient_id: str, db: Db) -> dict[str, Any]:
    return ingredient_out(ingredient_or_404(db, ingredient_id))


@ingredients_router.patch("/ingredients/{ingredient_id}")
async def patch_ingredient(ingredient_id: str, request: Request, db: Db) -> dict[str, Any]:
    row = ingredient_or_404(db, ingredient_id)
    body = await read_body(request)
    data = check(IngredientIn, {**ingredient_out(row), **body})
    clash = db.scalar(
        select(Ingredient.id).where(Ingredient.name == data.name, Ingredient.id != row.id)
    )
    if clash is not None:
        raise HTTPException(409, "an ingredient with this name already exists")
    row.name = data.name
    row.unit = data.unit
    row.cost_cents = cents_of(data.costPerUnit)
    db.commit()
    return ingredient_out(row)


@ingredients_router.delete("/ingredients/{ingredient_id}", status_code=204)
def delete_ingredient(ingredient_id: str, db: Db) -> Response:
    row = ingredient_or_404(db, ingredient_id)
    used = db.scalar(select(DishLine.id).where(DishLine.ingredient_id == row.id).limit(1))
    if used is not None:
        raise HTTPException(409, "this ingredient is used in a dish")
    db.delete(row)
    db.commit()
    return Response(status_code=204)


# ----- dishes ------------------------------------------------------------------------------


@dishes_router.get("/dishes")
def list_dishes(request: Request, db: Db) -> list[dict[str, Any]]:
    section = choice_param(request, "section", SECTIONS)
    status = choice_param(request, "status", STATUSES)
    low = bool_param(request, "lowMargin")
    price_gte = number_param(request, "price.gte")
    price_lte = number_param(request, "price.lte")
    margin_gte = number_param(request, "margin.gte")
    margin_lt = number_param(request, "margin.lt")
    q = opt(request, "q")

    totals = dish_totals(db)
    views = [dish_out(row, totals) for row in db.scalars(select(Dish).order_by(Dish.name))]

    def keep(view: dict[str, Any]) -> bool:
        if section is not None and view["section"] != section:
            return False
        if status is not None and view["status"] != status:
            return False
        if low is not None and view["lowMargin"] != low:
            return False
        if price_gte is not None and view["price"] < price_gte:
            return False
        if price_lte is not None and view["price"] > price_lte:
            return False
        if margin_gte is not None and view["margin"] < margin_gte:
            return False
        if margin_lt is not None and view["margin"] >= margin_lt:
            return False
        return q is None or q.lower() in view["name"].lower()

    return [view for view in views if keep(view)]


@dishes_router.post("/dishes", status_code=201)
async def create_dish(request: Request, db: Db) -> dict[str, Any]:
    data = check(DishIn, await read_body(request))
    if db.scalar(select(Dish.id).where(Dish.name == data.name)) is not None:
        raise HTTPException(409, "a dish with this name already exists")
    row = Dish(
        id=str(uuid4()),
        name=data.name,
        section=data.section,
        price_cents=cents_of(data.price),
        status="draft",
    )
    db.add(row)
    db.commit()
    return dish_out(row, {})


@dishes_router.get("/dishes/{dish_id}")
def get_dish(dish_id: str, db: Db) -> dict[str, Any]:
    return dish_out(dish_or_404(db, dish_id), dish_totals(db))


@dishes_router.patch("/dishes/{dish_id}")
async def patch_dish(dish_id: str, request: Request, db: Db) -> dict[str, Any]:
    row = dish_or_404(db, dish_id)
    body = await read_body(request)
    data = check(DishIn, {**dish_out(row, {}), **body})
    clash = db.scalar(select(Dish.id).where(Dish.name == data.name, Dish.id != row.id))
    if clash is not None:
        raise HTTPException(409, "a dish with this name already exists")
    row.name = data.name
    row.section = data.section
    row.price_cents = cents_of(data.price)
    db.commit()
    return dish_out(row, dish_totals(db))


@dishes_router.delete("/dishes/{dish_id}", status_code=204)
def delete_dish(dish_id: str, db: Db) -> Response:
    row = dish_or_404(db, dish_id)
    if row.status == "on-menu":
        raise HTTPException(409, "a dish on the menu cannot be deleted")
    for line in db.scalars(select(DishLine).where(DishLine.dish_id == row.id)).all():
        db.delete(line)
    db.delete(row)
    db.commit()
    return Response(status_code=204)


@dishes_router.post("/dishes/{dish_id}/publish")
def publish_dish(dish_id: str, db: Db) -> dict[str, Any]:
    row = dish_or_404(db, dish_id)
    if row.status != "draft":
        raise HTTPException(409, "only a draft can be put on the menu")
    totals = dish_totals(db)
    view = dish_out(row, totals)
    if view["lineCount"] == 0:
        raise HTTPException(409, "a dish with no recipe cannot go on the menu")
    if view["lowMargin"]:
        raise HTTPException(409, f"the margin is below the {MARGIN_FLOOR}% floor")
    row.status = "on-menu"
    db.commit()
    return dish_out(row, totals)


@dishes_router.post("/dishes/{dish_id}/retire")
def retire_dish(dish_id: str, db: Db) -> dict[str, Any]:
    row = dish_or_404(db, dish_id)
    if row.status != "on-menu":
        raise HTTPException(409, "only a dish on the menu can be retired")
    row.status = "retired"
    db.commit()
    return dish_out(row, dish_totals(db))


@dishes_router.post("/dishes/{dish_id}/rework")
def rework_dish(dish_id: str, db: Db) -> dict[str, Any]:
    row = dish_or_404(db, dish_id)
    if row.status not in ("on-menu", "retired"):
        raise HTTPException(409, "this dish is already a draft")
    row.status = "draft"
    db.commit()
    return dish_out(row, dish_totals(db))


@dishes_router.get("/dishes/{dish_id}/dish-lines")
def list_dish_lines_of_dish(dish_id: str, db: Db) -> list[dict[str, Any]]:
    dish_or_404(db, dish_id)
    costs = ingredient_costs(db)
    rows = db.scalars(select(DishLine).where(DishLine.dish_id == dish_id))
    return [line_out(row, costs) for row in rows]


# ----- recipe lines ------------------------------------------------------------------------


def ensure_not_on_menu(db: Session, dish_ids: set[str]) -> None:
    for dish_id in dish_ids:
        dish = db.get(Dish, dish_id)
        if dish is not None and dish.status == "on-menu":
            raise HTTPException(409, "take the dish back to draft before changing its recipe")


def ensure_refs(db: Session, dish_id: str, ingredient_id: str) -> None:
    if db.get(Dish, dish_id) is None:
        raise HTTPException(400, "dishId: no such dish")
    if db.get(Ingredient, ingredient_id) is None:
        raise HTTPException(400, "ingredientId: no such ingredient")


def ensure_unique_line(db: Session, dish_id: str, ingredient_id: str, own_id: str | None) -> None:
    stmt = select(DishLine.id).where(
        DishLine.dish_id == dish_id, DishLine.ingredient_id == ingredient_id
    )
    if own_id is not None:
        stmt = stmt.where(DishLine.id != own_id)
    if db.scalar(stmt) is not None:
        raise HTTPException(409, "this ingredient is already in the recipe")


@dish_lines_router.get("/dish-lines")
def list_dish_lines(request: Request, db: Db) -> list[dict[str, Any]]:
    dish_id = opt(request, "dishId")
    ingredient_id = opt(request, "ingredientId")
    stmt = select(DishLine)
    if dish_id is not None:
        stmt = stmt.where(DishLine.dish_id == dish_id)
    if ingredient_id is not None:
        stmt = stmt.where(DishLine.ingredient_id == ingredient_id)
    costs = ingredient_costs(db)
    return [line_out(row, costs) for row in db.scalars(stmt)]


@dish_lines_router.post("/dish-lines", status_code=201)
async def create_dish_line(request: Request, db: Db) -> dict[str, Any]:
    data = check(DishLineIn, await read_body(request))
    ensure_refs(db, data.dishId, data.ingredientId)
    ensure_not_on_menu(db, {data.dishId})
    ensure_unique_line(db, data.dishId, data.ingredientId, None)
    row = DishLine(
        id=str(uuid4()),
        dish_id=data.dishId,
        ingredient_id=data.ingredientId,
        quantity_milli=quantity_of(data.quantity),
    )
    db.add(row)
    db.commit()
    return line_out(row, ingredient_costs(db))


@dish_lines_router.get("/dish-lines/{line_id}")
def get_dish_line(line_id: str, db: Db) -> dict[str, Any]:
    return line_out(line_or_404(db, line_id), ingredient_costs(db))


@dish_lines_router.patch("/dish-lines/{line_id}")
async def patch_dish_line(line_id: str, request: Request, db: Db) -> dict[str, Any]:
    row = line_or_404(db, line_id)
    body = await read_body(request)
    current = {
        "dishId": row.dish_id,
        "ingredientId": row.ingredient_id,
        "quantity": row.quantity_milli / 1000,
    }
    data = check(DishLineIn, {**current, **body})
    ensure_refs(db, data.dishId, data.ingredientId)
    ensure_not_on_menu(db, {row.dish_id, data.dishId})
    ensure_unique_line(db, data.dishId, data.ingredientId, row.id)
    row.dish_id = data.dishId
    row.ingredient_id = data.ingredientId
    row.quantity_milli = quantity_of(data.quantity)
    db.commit()
    return line_out(row, ingredient_costs(db))


@dish_lines_router.delete("/dish-lines/{line_id}", status_code=204)
def delete_dish_line(line_id: str, db: Db) -> Response:
    row = line_or_404(db, line_id)
    ensure_not_on_menu(db, {row.dish_id})
    db.delete(row)
    db.commit()
    return Response(status_code=204)
