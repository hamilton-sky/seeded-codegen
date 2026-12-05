from typing import Annotated, Any

from fastapi import APIRouter, Query, Response
from sqlalchemy import select
from sqlalchemy.orm import Session

from server.common import Db, need_line, new_id, recipe_is_locked, recipe_locked_message
from server.domain import euros, line_cost_cents, quantity_to_milli
from server.errors import bad_request, conflict
from server.schemas import DishLineIn, DishLinePatch
from server.tables import DishLineRow, DishRow, IngredientRow

router = APIRouter()


def line_view(line: DishLineRow, cost_cents: int) -> dict[str, Any]:
    return {
        "id": line.id,
        "dishId": line.dish_id,
        "ingredientId": line.ingredient_id,
        "quantity": line.quantity_milli / 1000,
        "lineCost": euros(cost_cents),
    }


def line_rows(session: Session, dish_id: str | None = None, ingredient_id: str | None = None) -> list[dict[str, Any]]:
    stmt = select(DishLineRow, IngredientRow.cost_cents, IngredientRow.name).join(
        IngredientRow, IngredientRow.id == DishLineRow.ingredient_id
    )
    if dish_id is not None:
        stmt = stmt.where(DishLineRow.dish_id == dish_id)
    if ingredient_id is not None:
        stmt = stmt.where(DishLineRow.ingredient_id == ingredient_id)
    rows = sorted(session.execute(stmt).all(), key=lambda r: r[2].casefold())
    return [line_view(line, line_cost_cents(line.quantity_milli, cost)) for line, cost, _name in rows]


def _line_cost(session: Session, line: DishLineRow) -> int:
    ingredient = session.get(IngredientRow, line.ingredient_id)
    cost = ingredient.cost_cents if ingredient is not None else 0
    return line_cost_cents(line.quantity_milli, cost)


def _duplicate(session: Session, dish_id: str, ingredient_id: str, own_id: str | None) -> bool:
    found = session.scalars(
        select(DishLineRow.id).where(DishLineRow.dish_id == dish_id, DishLineRow.ingredient_id == ingredient_id)
    ).all()
    return any(line_id != own_id for line_id in found)


@router.get("/dish-lines")
def list_dish_lines(
    db: Db,
    ingredient_id: Annotated[str | None, Query(alias="ingredientId")] = None,
    dish_id: Annotated[str | None, Query(alias="dishId")] = None,
) -> list[dict[str, Any]]:
    return line_rows(db, dish_id=dish_id or None, ingredient_id=ingredient_id or None)


@router.post("/dish-lines", status_code=201)
def create_dish_line(payload: DishLineIn, db: Db) -> dict[str, Any]:
    dish = db.get(DishRow, payload.dish_id)
    if dish is None:
        raise bad_request("dishId: unknown dish")
    ingredient = db.get(IngredientRow, payload.ingredient_id)
    if ingredient is None:
        raise bad_request("ingredientId: unknown ingredient")
    quantity = quantity_to_milli(payload.quantity)
    if recipe_is_locked(dish):
        raise conflict(recipe_locked_message())
    if _duplicate(db, dish.id, ingredient.id, None):
        raise conflict("this ingredient is already in the recipe")
    line = DishLineRow(id=new_id(), dish_id=dish.id, ingredient_id=ingredient.id, quantity_milli=quantity)
    db.add(line)
    db.commit()
    return line_view(line, line_cost_cents(quantity, ingredient.cost_cents))


@router.get("/dish-lines/{line_id}")
def get_dish_line(line_id: str, db: Db) -> dict[str, Any]:
    line = need_line(db, line_id)
    return line_view(line, _line_cost(db, line))


@router.patch("/dish-lines/{line_id}")
def update_dish_line(line_id: str, payload: DishLinePatch, db: Db) -> dict[str, Any]:
    line = need_line(db, line_id)
    dish = db.get(DishRow, line.dish_id)
    if dish is None:
        raise bad_request("dishId: unknown dish")
    new_ingredient = None
    if payload.ingredient_id is not None:
        new_ingredient = db.get(IngredientRow, payload.ingredient_id)
        if new_ingredient is None:
            raise bad_request("ingredientId: unknown ingredient")
    quantity = quantity_to_milli(payload.quantity) if payload.quantity is not None else None
    if recipe_is_locked(dish):
        raise conflict(recipe_locked_message())
    ingredient_id = new_ingredient.id if new_ingredient is not None else line.ingredient_id
    if _duplicate(db, dish.id, ingredient_id, line.id):
        raise conflict("this ingredient is already in the recipe")
    line.ingredient_id = ingredient_id
    if quantity is not None:
        line.quantity_milli = quantity
    db.commit()
    return line_view(line, _line_cost(db, line))


@router.delete("/dish-lines/{line_id}", status_code=204)
def delete_dish_line(line_id: str, db: Db) -> Response:
    line = need_line(db, line_id)
    dish = db.get(DishRow, line.dish_id)
    if dish is not None and recipe_is_locked(dish):
        raise conflict(recipe_locked_message())
    db.delete(line)
    db.commit()
    return Response(status_code=204)
