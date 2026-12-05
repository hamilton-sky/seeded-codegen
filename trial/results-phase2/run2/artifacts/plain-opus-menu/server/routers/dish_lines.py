"""/dish-lines: the recipe lines."""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, Request, Response
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..db import get_session
from ..errors import bad, conflict, not_found
from ..schemas import LineCreate, LineUpdate, line_out
from ..tables import Dish, DishLine, Ingredient
from .common import query

router = APIRouter()


def load(session: Session, line_id: str) -> DishLine:
    line = session.get(DishLine, line_id)
    if line is None:
        raise not_found("dish line")
    return line


def editable(dish: Dish) -> None:
    if dish.status == "on-menu":
        raise conflict(
            f"{dish.name} is on the menu: take it back to draft to change its recipe"
        )


def duplicate(session: Session, dish_id: str, ingredient_id: str, own: str | None) -> None:
    stmt = select(DishLine.id).where(
        DishLine.dish_id == dish_id, DishLine.ingredient_id == ingredient_id
    )
    if own:
        stmt = stmt.where(DishLine.id != own)
    if session.scalar(stmt) is not None:
        raise conflict("this ingredient is already in the recipe")


@router.get("")
async def list_lines(
    request: Request, session: Session = Depends(get_session)
) -> list[dict[str, Any]]:
    stmt = select(DishLine).order_by(DishLine.created)
    ingredient_id = query(request, "ingredientId")
    if ingredient_id:
        stmt = stmt.where(DishLine.ingredient_id == ingredient_id)
    dish_id = query(request, "dishId")
    if dish_id:
        stmt = stmt.where(DishLine.dish_id == dish_id)
    return [line_out(line) for line in session.scalars(stmt)]


@router.post("", status_code=201)
async def create_line(
    body: LineCreate, session: Session = Depends(get_session)
) -> dict[str, Any]:
    dish = session.get(Dish, body.dish_id)
    if dish is None:
        raise bad("unknown dish")
    if session.get(Ingredient, body.ingredient_id) is None:
        raise bad("unknown ingredient")
    editable(dish)
    duplicate(session, dish.id, body.ingredient_id, None)
    line = DishLine(
        dish_id=dish.id, ingredient_id=body.ingredient_id, quantity_milli=body.quantity
    )
    session.add(line)
    session.commit()
    session.refresh(line)
    return line_out(line)


@router.get("/{line_id}")
async def get_line(line_id: str, session: Session = Depends(get_session)) -> dict[str, Any]:
    return line_out(load(session, line_id))


@router.patch("/{line_id}")
async def update_line(
    line_id: str, body: LineUpdate, session: Session = Depends(get_session)
) -> dict[str, Any]:
    line = load(session, line_id)
    new_dish = line.dish
    if body.dish_id is not None and body.dish_id != line.dish_id:
        found = session.get(Dish, body.dish_id)
        if found is None:
            raise bad("unknown dish")
        new_dish = found
    if body.ingredient_id is not None and session.get(Ingredient, body.ingredient_id) is None:
        raise bad("unknown ingredient")
    editable(line.dish)
    editable(new_dish)
    ingredient_id = body.ingredient_id or line.ingredient_id
    duplicate(session, new_dish.id, ingredient_id, line.id)
    line.dish_id = new_dish.id
    line.ingredient_id = ingredient_id
    if body.quantity is not None:
        line.quantity_milli = body.quantity
    session.commit()
    session.expire_all()
    return line_out(load(session, line_id))


@router.delete("/{line_id}", status_code=204)
async def delete_line(line_id: str, session: Session = Depends(get_session)) -> Response:
    line = load(session, line_id)
    editable(line.dish)
    session.delete(line)
    session.commit()
    return Response(status_code=204)
