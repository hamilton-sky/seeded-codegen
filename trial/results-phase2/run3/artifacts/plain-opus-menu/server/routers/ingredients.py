from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Request, Response
from sqlalchemy import func, select

from ..db import DishLine, Ingredient
from ..errors import ApiError
from ..logic import by_insertion, get_or_404, ingredient_json, name_taken, session
from ..schemas import IngredientCreate, IngredientPatch, reject_nulls, to_cents

router = APIRouter()
UNITS = ("kg", "l", "each")


@router.get("")
async def list_ingredients(request: Request) -> list[dict[str, Any]]:
    params = request.query_params
    with session(request) as s:
        stmt = select(Ingredient).order_by(by_insertion())
        unit = params.get("unit")
        if unit is not None and unit != "":
            if unit not in UNITS:
                raise ApiError(400, "unit: must be one of kg, l, each")
            stmt = stmt.where(Ingredient.unit == unit)
        q = params.get("q")
        if q:
            stmt = stmt.where(func.lower(Ingredient.name).contains(q.strip().lower()))
        return [ingredient_json(i) for i in s.scalars(stmt)]


@router.post("", status_code=201)
async def create_ingredient(request: Request, body: IngredientCreate) -> dict[str, Any]:
    with session(request) as s:
        if name_taken(s, Ingredient, body.name, None):
            raise ApiError(409, f"an ingredient named {body.name!r} already exists")
        row = Ingredient(name=body.name, unit=body.unit, cost_cents=to_cents(body.cost_per_unit))
        s.add(row)
        s.commit()
        return ingredient_json(row)


@router.get("/{id}")
async def get_ingredient(request: Request, id: str) -> dict[str, Any]:
    with session(request) as s:
        return ingredient_json(get_or_404(s, Ingredient, id, "ingredient"))


@router.patch("/{id}")
async def patch_ingredient(request: Request, id: str, body: IngredientPatch) -> dict[str, Any]:
    with session(request) as s:
        row = get_or_404(s, Ingredient, id, "ingredient")
        reject_nulls(body)
        if body.name is not None:
            if name_taken(s, Ingredient, body.name, id):
                raise ApiError(409, f"an ingredient named {body.name!r} already exists")
            row.name = body.name
        if body.unit is not None:
            row.unit = body.unit
        if body.cost_per_unit is not None:
            row.cost_cents = to_cents(body.cost_per_unit)
        s.commit()
        return ingredient_json(row)


@router.delete("/{id}", status_code=204)
async def delete_ingredient(request: Request, id: str) -> Response:
    with session(request) as s:
        row = get_or_404(s, Ingredient, id, "ingredient")
        used = s.execute(select(DishLine.id).where(DishLine.ingredient_id == id)).first()
        if used is not None:
            raise ApiError(409, "this ingredient is used in a dish and can't be removed")
        s.delete(row)
        s.commit()
        return Response(status_code=204)
