"""/dish-lines"""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Request, Response
from sqlalchemy import select
from sqlalchemy.orm import Session

from server.costing import line_view, next_seq, to_milli
from server.db import Dish, DishLine, Ingredient
from server.deps import SessionDep
from server.errors import bad, conflict, not_found
from server.schemas import DishLineIn, DishLinePatch

router = APIRouter()


def _find(session: Session, line_id: str) -> DishLine:
    row = session.get(DishLine, line_id)
    if row is None:
        raise not_found(f"Recipe line {line_id} not found")
    return row


def _dish(session: Session, dish_id: str) -> Dish:
    dish = session.get(Dish, dish_id)
    if dish is None:
        raise bad(f"dishId: unknown dish {dish_id}")
    return dish


def _ingredient(session: Session, ingredient_id: str) -> Ingredient:
    ing = session.get(Ingredient, ingredient_id)
    if ing is None:
        raise bad(f"ingredientId: unknown ingredient {ingredient_id}")
    return ing


def _editable(dish: Dish) -> None:
    if dish.status == "on-menu":
        raise conflict(f"{dish.name} is on the menu: take it back to draft to change its recipe")


def _unique(session: Session, dish_id: str, ingredient_id: str, except_id: str | None = None) -> None:
    stmt = select(DishLine.id).where(DishLine.dish_id == dish_id, DishLine.ingredient_id == ingredient_id)
    if except_id:
        stmt = stmt.where(DishLine.id != except_id)
    if session.scalar(stmt) is not None:
        raise conflict("This ingredient is already in the recipe")


@router.get("")
async def list_lines(request: Request, session: SessionDep) -> list[dict[str, Any]]:
    params = request.query_params
    stmt = select(DishLine, Ingredient).join(Ingredient, Ingredient.id == DishLine.ingredient_id)
    if params.get("ingredientId"):
        stmt = stmt.where(DishLine.ingredient_id == params["ingredientId"])
    if params.get("dishId"):
        stmt = stmt.where(DishLine.dish_id == params["dishId"])
    stmt = stmt.order_by(DishLine.seq)
    return [line_view(line, ing) for line, ing in session.execute(stmt)]


@router.post("", status_code=201)
async def create_line(body: DishLineIn, session: SessionDep) -> dict[str, Any]:
    dish = _dish(session, body.dishId)
    ing = _ingredient(session, body.ingredientId)
    _editable(dish)
    _unique(session, dish.id, ing.id)
    row = DishLine(
        seq=next_seq(session, DishLine),
        dish_id=dish.id,
        ingredient_id=ing.id,
        quantity_milli=to_milli(body.quantity),
    )
    session.add(row)
    session.commit()
    return line_view(row, ing)


@router.get("/{line_id}")
async def get_line(line_id: str, session: SessionDep) -> dict[str, Any]:
    row = _find(session, line_id)
    return line_view(row, _ingredient(session, row.ingredient_id))


@router.patch("/{line_id}")
async def patch_line(
    line_id: str, body: DishLinePatch, session: SessionDep
) -> dict[str, Any]:
    row = _find(session, line_id)
    old_dish = _dish(session, row.dish_id)
    new_dish = _dish(session, body.dishId) if body.dishId is not None else old_dish
    ing = _ingredient(session, body.ingredientId if body.ingredientId is not None else row.ingredient_id)
    _editable(old_dish)
    _editable(new_dish)
    _unique(session, new_dish.id, ing.id, row.id)
    row.dish_id = new_dish.id
    row.ingredient_id = ing.id
    if body.quantity is not None:
        row.quantity_milli = to_milli(body.quantity)
    session.commit()
    return line_view(row, ing)


@router.delete("/{line_id}", status_code=204)
async def delete_line(line_id: str, session: SessionDep) -> Response:
    row = _find(session, line_id)
    _editable(_dish(session, row.dish_id))
    session.delete(row)
    session.commit()
    return Response(status_code=204)
