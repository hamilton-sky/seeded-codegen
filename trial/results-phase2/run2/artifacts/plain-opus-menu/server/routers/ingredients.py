"""/ingredients"""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, Request, Response
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..db import get_session
from ..errors import conflict, not_found
from ..schemas import IngredientCreate, IngredientUpdate, ingredient_out
from ..tables import DishLine, Ingredient
from .common import choice, query

router = APIRouter()


def load(session: Session, ingredient_id: str) -> Ingredient:
    ing = session.get(Ingredient, ingredient_id)
    if ing is None:
        raise not_found("ingredient")
    return ing


def name_taken(session: Session, name: str, own_id: str | None = None) -> bool:
    stmt = select(Ingredient.id).where(Ingredient.name == name)
    if own_id:
        stmt = stmt.where(Ingredient.id != own_id)
    return session.scalar(stmt) is not None


@router.get("")
async def list_ingredients(
    request: Request, session: Session = Depends(get_session)
) -> list[dict[str, Any]]:
    stmt = select(Ingredient).order_by(Ingredient.created)
    unit = choice(request, "unit", ("kg", "l", "each"))
    if unit:
        stmt = stmt.where(Ingredient.unit == unit)
    q = query(request, "q")
    if q:
        stmt = stmt.where(func.lower(Ingredient.name).contains(q.lower(), autoescape=True))
    return [ingredient_out(i) for i in session.scalars(stmt)]


@router.post("", status_code=201)
async def create_ingredient(
    body: IngredientCreate, session: Session = Depends(get_session)
) -> dict[str, Any]:
    if name_taken(session, body.name):
        raise conflict(f"an ingredient named {body.name!r} already exists")
    ing = Ingredient(name=body.name, unit=body.unit, cost_cents=body.cost_per_unit)
    session.add(ing)
    session.commit()
    return ingredient_out(ing)


@router.get("/{ingredient_id}")
async def get_ingredient(
    ingredient_id: str, session: Session = Depends(get_session)
) -> dict[str, Any]:
    return ingredient_out(load(session, ingredient_id))


@router.patch("/{ingredient_id}")
async def update_ingredient(
    ingredient_id: str, body: IngredientUpdate, session: Session = Depends(get_session)
) -> dict[str, Any]:
    ing = load(session, ingredient_id)
    if body.name is not None:
        if name_taken(session, body.name, ing.id):
            raise conflict(f"an ingredient named {body.name!r} already exists")
        ing.name = body.name
    if body.unit is not None:
        ing.unit = body.unit
    if body.cost_per_unit is not None:
        ing.cost_cents = body.cost_per_unit
    session.commit()
    return ingredient_out(ing)


@router.delete("/{ingredient_id}", status_code=204)
async def delete_ingredient(
    ingredient_id: str, session: Session = Depends(get_session)
) -> Response:
    ing = load(session, ingredient_id)
    used = session.scalar(
        select(func.count()).select_from(DishLine).where(DishLine.ingredient_id == ing.id)
    )
    if used:
        raise conflict("this ingredient is used in a dish and can not be removed")
    session.delete(ing)
    session.commit()
    return Response(status_code=204)
