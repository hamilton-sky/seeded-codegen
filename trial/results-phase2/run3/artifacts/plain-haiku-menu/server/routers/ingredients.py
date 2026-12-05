from typing import Any

from fastapi import APIRouter, Response
from sqlalchemy import select
from sqlalchemy.orm import Session

from server.common import Db, clean_name, ensure_name_free, ingredient_in_use, need_ingredient, new_id
from server.domain import UNITS, euros, money_to_cents
from server.errors import bad_request, conflict
from server.schemas import IngredientIn, IngredientPatch
from server.tables import IngredientRow

router = APIRouter()


def view(row: IngredientRow) -> dict[str, Any]:
    return {"id": row.id, "name": row.name, "unit": row.unit, "costPerUnit": euros(row.cost_cents)}


def _taken(db: Session) -> list[Any]:
    return list(db.execute(select(IngredientRow.id, IngredientRow.name)).all())


@router.get("/ingredients")
def list_ingredients(
    db: Db,
    unit: str | None = None,
    q: str | None = None,
) -> list[dict[str, Any]]:
    unit = unit or None
    if unit is not None and unit not in UNITS:
        raise bad_request("unit must be kg, l or each")
    rows = [
        row
        for row in db.scalars(select(IngredientRow)).all()
        if (unit is None or row.unit == unit) and (q is None or q.casefold() in row.name.casefold())
    ]
    rows.sort(key=lambda row: row.name.casefold())
    return [view(row) for row in rows]


@router.post("/ingredients", status_code=201)
def create_ingredient(payload: IngredientIn, db: Db) -> dict[str, Any]:
    name = clean_name(payload.name)
    cost = money_to_cents(payload.cost_per_unit, "costPerUnit", 1000)
    ensure_name_free(_taken(db), name, None, "ingredient")
    row = IngredientRow(id=new_id(), name=name, unit=payload.unit, cost_cents=cost)
    db.add(row)
    db.commit()
    return view(row)


@router.get("/ingredients/{ingredient_id}")
def get_ingredient(ingredient_id: str, db: Db) -> dict[str, Any]:
    return view(need_ingredient(db, ingredient_id))


@router.patch("/ingredients/{ingredient_id}")
def update_ingredient(ingredient_id: str, payload: IngredientPatch, db: Db) -> dict[str, Any]:
    row = need_ingredient(db, ingredient_id)
    name = clean_name(payload.name) if payload.name is not None else None
    cost = money_to_cents(payload.cost_per_unit, "costPerUnit", 1000) if payload.cost_per_unit is not None else None
    if payload.unit is not None and payload.unit != row.unit and ingredient_in_use(db, row.id):
        raise conflict("this ingredient is in a recipe, so its unit can't change")
    if name is not None:
        ensure_name_free(_taken(db), name, row.id, "ingredient")
        row.name = name
    if payload.unit is not None:
        row.unit = payload.unit
    if cost is not None:
        row.cost_cents = cost
    db.commit()
    return view(row)


@router.delete("/ingredients/{ingredient_id}", status_code=204)
def delete_ingredient(ingredient_id: str, db: Db) -> Response:
    row = need_ingredient(db, ingredient_id)
    if ingredient_in_use(db, row.id):
        raise conflict("this ingredient is in a recipe; take it out of the recipes first")
    db.delete(row)
    db.commit()
    return Response(status_code=204)
