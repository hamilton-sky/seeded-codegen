from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Request, Response
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..db import Dish, DishLine, Ingredient
from ..errors import ApiError
from ..logic import by_insertion, get_or_404, line_json, session
from ..schemas import DishLineCreate, DishLinePatch, reject_nulls, to_milli

router = APIRouter()


def _dish(s: Session, dish_id: str) -> Dish:
    dish = s.get(Dish, dish_id)
    if dish is None:
        raise ApiError(400, "dishId: no such dish")
    return dish


def _ingredient(s: Session, ingredient_id: str) -> Ingredient:
    ing = s.get(Ingredient, ingredient_id)
    if ing is None:
        raise ApiError(400, "ingredientId: no such ingredient")
    return ing


def _editable(dish: Dish) -> None:
    if dish.status == "on-menu":
        raise ApiError(
            409, f"{dish.name!r} is on the menu: take it back to draft to change its recipe"
        )


def _unique(s: Session, dish_id: str, ingredient_id: str, own: str | None) -> None:
    stmt = select(DishLine.id).where(
        DishLine.dish_id == dish_id, DishLine.ingredient_id == ingredient_id
    )
    if own is not None:
        stmt = stmt.where(DishLine.id != own)
    if s.execute(stmt).first() is not None:
        raise ApiError(409, "this ingredient is already in the recipe")


@router.get("")
async def list_lines(request: Request) -> list[dict[str, Any]]:
    params = request.query_params
    with session(request) as s:
        stmt = (
            select(DishLine, Ingredient)
            .join(Ingredient, DishLine.ingredient_id == Ingredient.id)
            .order_by(by_insertion("dish_lines"))
        )
        if params.get("ingredientId"):
            stmt = stmt.where(DishLine.ingredient_id == params["ingredientId"])
        if params.get("dishId"):
            stmt = stmt.where(DishLine.dish_id == params["dishId"])
        return [line_json(line, ing) for line, ing in s.execute(stmt).all()]


@router.post("", status_code=201)
async def create_line(request: Request, body: DishLineCreate) -> dict[str, Any]:
    with session(request) as s:
        dish = _dish(s, body.dish_id)
        ing = _ingredient(s, body.ingredient_id)
        _editable(dish)
        _unique(s, dish.id, ing.id, None)
        row = DishLine(dish_id=dish.id, ingredient_id=ing.id, quantity_milli=to_milli(body.quantity))
        s.add(row)
        s.commit()
        return line_json(row, ing)


@router.get("/{id}")
async def get_line(request: Request, id: str) -> dict[str, Any]:
    with session(request) as s:
        row = get_or_404(s, DishLine, id, "recipe line")
        return line_json(row, _ingredient(s, row.ingredient_id))


@router.patch("/{id}")
async def patch_line(request: Request, id: str, body: DishLinePatch) -> dict[str, Any]:
    with session(request) as s:
        row = get_or_404(s, DishLine, id, "recipe line")
        reject_nulls(body)
        old_dish = _dish(s, row.dish_id)
        dish = _dish(s, body.dish_id) if body.dish_id is not None else old_dish
        ing = _ingredient(s, body.ingredient_id or row.ingredient_id)
        _editable(old_dish)
        _editable(dish)
        _unique(s, dish.id, ing.id, id)
        row.dish_id = dish.id
        row.ingredient_id = ing.id
        if body.quantity is not None:
            row.quantity_milli = to_milli(body.quantity)
        s.commit()
        return line_json(row, ing)


@router.delete("/{id}", status_code=204)
async def delete_line(request: Request, id: str) -> Response:
    with session(request) as s:
        row = get_or_404(s, DishLine, id, "recipe line")
        _editable(_dish(s, row.dish_id))
        s.delete(row)
        s.commit()
        return Response(status_code=204)
