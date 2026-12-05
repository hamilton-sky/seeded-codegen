import uuid
from typing import Annotated

from fastapi import APIRouter, Query, Response
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..deps import SessionDep
from ..domain import reject_nulls, to_cents
from ..errors import ApiError
from ..schemas import IngredientIn, IngredientPatch, Unit
from ..tables import DishLineRow, IngredientRow

router = APIRouter()


def ingredient_json(row: IngredientRow) -> dict[str, object]:
    return {"id": row.id, "name": row.name, "unit": row.unit, "costPerUnit": row.cost_cents / 100}


def load_ingredient(session: Session, ingredient_id: str) -> IngredientRow:
    row = session.get(IngredientRow, ingredient_id)
    if row is None:
        raise ApiError(404, "Ingredient not found")
    return row


def ensure_name_free(session: Session, name_key: str, own_id: str | None) -> None:
    taken = session.scalar(select(IngredientRow.id).where(IngredientRow.name_key == name_key))
    if taken is not None and taken != own_id:
        raise ApiError(409, "An ingredient with this name already exists")


@router.get("")
def list_ingredients(
    session: SessionDep,
    unit: Annotated[Unit | None, Query()] = None,
    q: Annotated[str | None, Query()] = None,
) -> list[dict[str, object]]:
    stmt = select(IngredientRow).order_by(IngredientRow.name_key)
    if unit is not None:
        stmt = stmt.where(IngredientRow.unit == unit)
    if q:
        stmt = stmt.where(func.instr(IngredientRow.name_key, q.casefold()) > 0)
    return [ingredient_json(row) for row in session.scalars(stmt).all()]


@router.post("", status_code=201)
def create_ingredient(body: IngredientIn, session: SessionDep) -> dict[str, object]:
    key = body.name.casefold()
    ensure_name_free(session, key, None)
    row = IngredientRow(
        id=str(uuid.uuid4()),
        name=body.name,
        name_key=key,
        unit=body.unit,
        cost_cents=to_cents(body.cost_per_unit),
    )
    session.add(row)
    session.commit()
    return ingredient_json(row)


@router.get("/{item_id}")
def get_ingredient(item_id: str, session: SessionDep) -> dict[str, object]:
    return ingredient_json(load_ingredient(session, item_id))


@router.patch("/{item_id}")
def update_ingredient(item_id: str, body: IngredientPatch, session: SessionDep) -> dict[str, object]:
    row = load_ingredient(session, item_id)
    reject_nulls(body)
    if body.name is not None:
        key = body.name.casefold()
        ensure_name_free(session, key, row.id)
        row.name = body.name
        row.name_key = key
    if body.unit is not None:
        row.unit = body.unit
    if body.cost_per_unit is not None:
        row.cost_cents = to_cents(body.cost_per_unit)
    session.commit()
    return ingredient_json(row)


@router.delete("/{item_id}", status_code=204)
def delete_ingredient(item_id: str, session: SessionDep) -> Response:
    row = load_ingredient(session, item_id)
    used = session.scalar(
        select(func.count()).select_from(DishLineRow).where(DishLineRow.ingredient_id == row.id)
    )
    if used:
        raise ApiError(409, "This ingredient is used in a dish's recipe")
    session.delete(row)
    session.commit()
    return Response(status_code=204)
