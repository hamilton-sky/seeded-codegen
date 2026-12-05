import uuid
from typing import Annotated

from fastapi import APIRouter, Query, Response
from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from ..deps import SessionDep
from ..domain import (
    dec,
    dish_figures,
    dish_totals,
    line_json,
    lines_with_cost,
    reject_nulls,
    to_cents,
)
from ..errors import ApiError
from ..schemas import DishIn, DishPatch, DishStatus, Section
from ..tables import DishLineRow, DishRow

router = APIRouter()


def load_dish(session: Session, dish_id: str) -> DishRow:
    row = session.get(DishRow, dish_id)
    if row is None:
        raise ApiError(404, "Dish not found")
    return row


def ensure_name_free(session: Session, name_key: str, own_id: str | None) -> None:
    taken = session.scalar(select(DishRow.id).where(DishRow.name_key == name_key))
    if taken is not None and taken != own_id:
        raise ApiError(409, "A dish with this name already exists")


def dish_response(session: Session, row: DishRow) -> dict[str, object]:
    return dish_figures([row], dish_totals(session, row.id))[0].to_json()


@router.get("")
def list_dishes(
    session: SessionDep,
    section: Annotated[Section | None, Query()] = None,
    status: Annotated[DishStatus | None, Query()] = None,
    low_margin: Annotated[bool | None, Query(alias="lowMargin")] = None,
    price_gte: Annotated[float | None, Query(alias="price.gte")] = None,
    price_lte: Annotated[float | None, Query(alias="price.lte")] = None,
    margin_gte: Annotated[float | None, Query(alias="margin.gte")] = None,
    margin_lt: Annotated[float | None, Query(alias="margin.lt")] = None,
    margin_lte: Annotated[float | None, Query(alias="margin.lte")] = None,
    q: Annotated[str | None, Query()] = None,
) -> list[dict[str, object]]:
    rows = session.scalars(select(DishRow).order_by(DishRow.name_key)).all()
    figures = dish_figures(rows, dish_totals(session))
    if section is not None:
        figures = [f for f in figures if f.row.section == section]
    if status is not None:
        figures = [f for f in figures if f.row.status == status]
    if low_margin is not None:
        figures = [f for f in figures if f.low_margin == low_margin]
    if price_gte is not None:
        figures = [f for f in figures if dec(f.row.price_cents / 100) >= dec(price_gte)]
    if price_lte is not None:
        figures = [f for f in figures if dec(f.row.price_cents / 100) <= dec(price_lte)]
    if margin_gte is not None:
        figures = [f for f in figures if f.margin >= dec(margin_gte)]
    if margin_lt is not None:
        figures = [f for f in figures if f.margin < dec(margin_lt)]
    if margin_lte is not None:
        figures = [f for f in figures if f.margin <= dec(margin_lte)]
    if q:
        key = q.casefold()
        figures = [f for f in figures if key in f.row.name_key]
    return [f.to_json() for f in figures]


@router.post("", status_code=201)
def create_dish(body: DishIn, session: SessionDep) -> dict[str, object]:
    key = body.name.casefold()
    ensure_name_free(session, key, None)
    row = DishRow(
        id=str(uuid.uuid4()),
        name=body.name,
        name_key=key,
        section=body.section,
        price_cents=to_cents(body.price),
        status="draft",
    )
    session.add(row)
    session.commit()
    return dish_response(session, row)


@router.get("/{dish_id}")
def get_dish(dish_id: str, session: SessionDep) -> dict[str, object]:
    return dish_response(session, load_dish(session, dish_id))


@router.patch("/{dish_id}")
def update_dish(dish_id: str, body: DishPatch, session: SessionDep) -> dict[str, object]:
    row = load_dish(session, dish_id)
    reject_nulls(body)
    if body.name is not None:
        key = body.name.casefold()
        ensure_name_free(session, key, row.id)
        row.name = body.name
        row.name_key = key
    if body.section is not None:
        row.section = body.section
    if body.price is not None:
        row.price_cents = to_cents(body.price)
    session.commit()
    return dish_response(session, row)


@router.delete("/{dish_id}", status_code=204)
def delete_dish(dish_id: str, session: SessionDep) -> Response:
    row = load_dish(session, dish_id)
    if row.status == "on-menu":
        raise ApiError(409, "A dish on the menu can't be deleted; take it back to draft first")
    session.execute(delete(DishLineRow).where(DishLineRow.dish_id == row.id))
    session.delete(row)
    session.commit()
    return Response(status_code=204)


@router.get("/{dish_id}/dish-lines")
def dish_recipe(dish_id: str, session: SessionDep) -> list[dict[str, object]]:
    load_dish(session, dish_id)
    return [line_json(line, cost) for line, cost in lines_with_cost(session, dish_id=dish_id)]


@router.post("/{dish_id}/publish")
def publish_dish(dish_id: str, session: SessionDep) -> dict[str, object]:
    row = load_dish(session, dish_id)
    if row.status != "draft":
        raise ApiError(409, "Only a draft dish can be put on the menu")
    figures = dish_figures([row], dish_totals(session, row.id))[0]
    if figures.line_count == 0:
        raise ApiError(409, "A dish needs a recipe before it goes on the menu")
    if figures.low_margin:
        raise ApiError(409, "The margin is below the 65% floor, so the dish can't go on the menu")
    row.status = "on-menu"
    session.commit()
    return dish_response(session, row)


@router.post("/{dish_id}/retire")
def retire_dish(dish_id: str, session: SessionDep) -> dict[str, object]:
    row = load_dish(session, dish_id)
    if row.status not in ("draft", "on-menu"):
        raise ApiError(409, "Only a draft or on-menu dish can be retired")
    row.status = "retired"
    session.commit()
    return dish_response(session, row)


@router.post("/{dish_id}/rework")
def rework_dish(dish_id: str, session: SessionDep) -> dict[str, object]:
    row = load_dish(session, dish_id)
    if row.status == "draft":
        raise ApiError(409, "The dish is already a draft")
    row.status = "draft"
    session.commit()
    return dish_response(session, row)
