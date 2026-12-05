"""/ingredients"""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Request, Response
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from server.costing import ingredient_view, next_seq, to_cents
from server.db import DishLine, Ingredient
from server.deps import SessionDep
from server.errors import bad, conflict, not_found
from server.schemas import UNITS, IngredientIn, IngredientPatch

router = APIRouter()


def find(session: Session, ingredient_id: str) -> Ingredient:
    row = session.get(Ingredient, ingredient_id)
    if row is None:
        raise not_found(f"Ingredient {ingredient_id} not found")
    return row


def _name_taken(session: Session, name: str, except_id: str | None = None) -> None:
    stmt = select(Ingredient.id).where(func.lower(Ingredient.name) == name.lower())
    if except_id:
        stmt = stmt.where(Ingredient.id != except_id)
    if session.scalar(stmt) is not None:
        raise conflict(f"An ingredient named {name!r} already exists")


@router.get("")
async def list_ingredients(request: Request, session: SessionDep) -> list[dict[str, Any]]:
    params = request.query_params
    stmt = select(Ingredient).order_by(Ingredient.seq)
    unit = params.get("unit")
    if unit:
        if unit not in UNITS:
            raise bad("unit must be one of kg, l, each")
        stmt = stmt.where(Ingredient.unit == unit)
    q = (params.get("q") or "").strip().lower()
    rows = session.scalars(stmt).all()
    if q:
        rows = [r for r in rows if q in r.name.lower()]
    return [ingredient_view(r) for r in rows]


@router.post("", status_code=201)
async def create_ingredient(body: IngredientIn, session: SessionDep) -> dict[str, Any]:
    _name_taken(session, body.name)
    row = Ingredient(
        seq=next_seq(session, Ingredient),
        name=body.name,
        unit=body.unit,
        cost_cents=to_cents(body.costPerUnit),
    )
    session.add(row)
    session.commit()
    return ingredient_view(row)


@router.get("/{ingredient_id}")
async def get_ingredient(ingredient_id: str, session: SessionDep) -> dict[str, Any]:
    return ingredient_view(find(session, ingredient_id))


@router.patch("/{ingredient_id}")
async def patch_ingredient(
    ingredient_id: str, body: IngredientPatch, session: SessionDep
) -> dict[str, Any]:
    row = find(session, ingredient_id)
    if body.name is not None:
        _name_taken(session, body.name, row.id)
        row.name = body.name
    if body.unit is not None:
        row.unit = body.unit
    if body.costPerUnit is not None:
        row.cost_cents = to_cents(body.costPerUnit)
    session.commit()
    return ingredient_view(row)


@router.delete("/{ingredient_id}", status_code=204)
async def delete_ingredient(ingredient_id: str, session: SessionDep) -> Response:
    row = find(session, ingredient_id)
    used = session.scalar(select(func.count()).select_from(DishLine).where(DishLine.ingredient_id == row.id))
    if used:
        raise conflict(f"{row.name} is used in {used} recipe line(s) and can't be removed")
    session.delete(row)
    session.commit()
    return Response(status_code=204)
