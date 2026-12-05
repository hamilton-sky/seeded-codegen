import uuid
from typing import Annotated

from fastapi import APIRouter, Query, Response
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..deps import SessionDep
from ..domain import line_json, lines_with_cost, reject_nulls, to_thousandths
from ..errors import ApiError
from ..schemas import DishLineIn, DishLinePatch
from ..tables import DishLineRow, DishRow, IngredientRow

router = APIRouter()


def load_line(session: Session, line_id: str) -> DishLineRow:
    row = session.get(DishLineRow, line_id)
    if row is None:
        raise ApiError(404, "Recipe line not found")
    return row


def ensure_dish_exists(session: Session, dish_id: str) -> DishRow:
    dish = session.get(DishRow, dish_id)
    if dish is None:
        raise ApiError(400, "Unknown dish")
    return dish


def ensure_ingredient_exists(session: Session, ingredient_id: str) -> IngredientRow:
    ingredient = session.get(IngredientRow, ingredient_id)
    if ingredient is None:
        raise ApiError(400, "Unknown ingredient")
    return ingredient


def ensure_not_taken(session: Session, dish_id: str, ingredient_id: str, own_id: str | None) -> None:
    other = session.scalar(
        select(DishLineRow.id).where(
            DishLineRow.dish_id == dish_id,
            DishLineRow.ingredient_id == ingredient_id,
        )
    )
    if other is not None and other != own_id:
        raise ApiError(409, "This ingredient is already in the recipe")


def ensure_recipe_editable(dish: DishRow) -> None:
    if dish.status == "on-menu":
        raise ApiError(409, "The recipe of a dish on the menu can't be changed; take it back to draft first")


@router.get("")
def list_lines(
    session: SessionDep,
    dish_id: Annotated[str | None, Query(alias="dishId")] = None,
    ingredient_id: Annotated[str | None, Query(alias="ingredientId")] = None,
) -> list[dict[str, object]]:
    return [line_json(line, cost) for line, cost in lines_with_cost(session, dish_id, ingredient_id)]


@router.post("", status_code=201)
def create_line(body: DishLineIn, session: SessionDep) -> dict[str, object]:
    dish = ensure_dish_exists(session, body.dish_id)
    ingredient = ensure_ingredient_exists(session, body.ingredient_id)
    ensure_recipe_editable(dish)
    ensure_not_taken(session, dish.id, ingredient.id, None)
    row = DishLineRow(
        id=str(uuid.uuid4()),
        dish_id=dish.id,
        ingredient_id=ingredient.id,
        quantity_milli=to_thousandths(body.quantity),
    )
    session.add(row)
    session.commit()
    return line_json(row, ingredient.cost_cents)


@router.get("/{line_id}")
def get_line(line_id: str, session: SessionDep) -> dict[str, object]:
    row = load_line(session, line_id)
    ingredient = ensure_ingredient_exists(session, row.ingredient_id)
    return line_json(row, ingredient.cost_cents)


@router.patch("/{line_id}")
def update_line(line_id: str, body: DishLinePatch, session: SessionDep) -> dict[str, object]:
    row = load_line(session, line_id)
    reject_nulls(body)
    new_dish_id = body.dish_id if body.dish_id is not None else row.dish_id
    new_ingredient_id = body.ingredient_id if body.ingredient_id is not None else row.ingredient_id
    old_dish = ensure_dish_exists(session, row.dish_id)
    new_dish = ensure_dish_exists(session, new_dish_id)
    ingredient = ensure_ingredient_exists(session, new_ingredient_id)
    ensure_recipe_editable(old_dish)
    ensure_recipe_editable(new_dish)
    ensure_not_taken(session, new_dish.id, ingredient.id, row.id)
    row.dish_id = new_dish.id
    row.ingredient_id = ingredient.id
    if body.quantity is not None:
        row.quantity_milli = to_thousandths(body.quantity)
    session.commit()
    return line_json(row, ingredient.cost_cents)


@router.delete("/{line_id}", status_code=204)
def delete_line(line_id: str, session: SessionDep) -> Response:
    row = load_line(session, line_id)
    ensure_recipe_editable(ensure_dish_exists(session, row.dish_id))
    session.delete(row)
    session.commit()
    return Response(status_code=204)
