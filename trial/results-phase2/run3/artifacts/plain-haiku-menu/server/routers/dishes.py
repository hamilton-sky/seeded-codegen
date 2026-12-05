import math
from typing import Annotated, Any

from fastapi import APIRouter, Query, Response
from sqlalchemy import delete, select

from sqlalchemy.orm import Session

from server.common import Db, clean_name, ensure_name_free, need_dish, new_id
from server.domain import (
    SECTIONS,
    STATUSES,
    euros,
    is_low_margin,
    margin_percent,
    money_to_cents,
    recipe_costs,
)
from server.errors import bad_request, conflict
from server.routers.dish_lines import line_rows
from server.schemas import DishIn, DishPatch
from server.tables import DishLineRow, DishRow

router = APIRouter()


def dish_view(dish: DishRow, cost_cents: int, line_count: int) -> dict[str, Any]:
    margin = margin_percent(dish.price_cents, cost_cents)
    return {
        "id": dish.id,
        "name": dish.name,
        "section": dish.section,
        "price": euros(dish.price_cents),
        "cost": euros(cost_cents),
        "margin": float(margin),
        "lowMargin": is_low_margin(margin),
        "lineCount": line_count,
        "status": dish.status,
    }


def _view_of(session: Session, dish: DishRow) -> dict[str, Any]:
    costs, counts = recipe_costs(session)
    return dish_view(dish, costs.get(dish.id, 0), counts.get(dish.id, 0))


def _number(raw: str | None, name: str) -> float | None:
    if raw is None:
        return None
    try:
        value = float(raw)
    except ValueError:
        raise bad_request(f"{name} must be a number") from None
    if not math.isfinite(value):
        raise bad_request(f"{name} must be a number")
    return value


def _flag(raw: str | None, name: str) -> bool | None:
    if raw is None or raw == "":
        return None
    if raw == "true":
        return True
    if raw == "false":
        return False
    raise bad_request(f"{name} must be true or false")


@router.get("/dishes")
def list_dishes(
    db: Db,
    section: str | None = None,
    status: str | None = None,
    low_margin: Annotated[str | None, Query(alias="lowMargin")] = None,
    q: str | None = None,
    price_gte: Annotated[str | None, Query(alias="price.gte")] = None,
    price_lte: Annotated[str | None, Query(alias="price.lte")] = None,
    margin_gte: Annotated[str | None, Query(alias="margin.gte")] = None,
    margin_lt: Annotated[str | None, Query(alias="margin.lt")] = None,
) -> list[dict[str, Any]]:
    section = section or None
    status = status or None
    if section is not None and section not in SECTIONS:
        raise bad_request("section must be starter, main, dessert or drink")
    if status is not None and status not in STATUSES:
        raise bad_request("status must be draft, on-menu or retired")
    flag = _flag(low_margin, "lowMargin")
    p_gte, p_lte = _number(price_gte, "price.gte"), _number(price_lte, "price.lte")
    m_gte, m_lt = _number(margin_gte, "margin.gte"), _number(margin_lt, "margin.lt")

    costs, counts = recipe_costs(db)
    out: list[dict[str, Any]] = []
    for dish in db.scalars(select(DishRow)).all():
        view = dish_view(dish, costs.get(dish.id, 0), counts.get(dish.id, 0))
        if section is not None and view["section"] != section:
            continue
        if status is not None and view["status"] != status:
            continue
        if flag is not None and view["lowMargin"] is not flag:
            continue
        if q is not None and q.casefold() not in view["name"].casefold():
            continue
        if p_gte is not None and view["price"] < p_gte:
            continue
        if p_lte is not None and view["price"] > p_lte:
            continue
        if m_gte is not None and view["margin"] < m_gte:
            continue
        if m_lt is not None and not view["margin"] < m_lt:
            continue
        out.append(view)
    out.sort(key=lambda v: str(v["name"]).casefold())
    return out


@router.post("/dishes", status_code=201)
def create_dish(payload: DishIn, db: Db) -> dict[str, Any]:
    name = clean_name(payload.name)
    price = money_to_cents(payload.price, "price", 500)
    ensure_name_free(db.execute(select(DishRow.id, DishRow.name)).all(), name, None, "dish")
    dish = DishRow(id=new_id(), name=name, section=payload.section, price_cents=price, status="draft")
    db.add(dish)
    db.commit()
    return _view_of(db, dish)


@router.get("/dishes/{dish_id}")
def get_dish(dish_id: str, db: Db) -> dict[str, Any]:
    return _view_of(db, need_dish(db, dish_id))


@router.patch("/dishes/{dish_id}")
def update_dish(dish_id: str, payload: DishPatch, db: Db) -> dict[str, Any]:
    dish = need_dish(db, dish_id)
    name = clean_name(payload.name) if payload.name is not None else None
    price = money_to_cents(payload.price, "price", 500) if payload.price is not None else None
    if name is not None:
        ensure_name_free(db.execute(select(DishRow.id, DishRow.name)).all(), name, dish.id, "dish")
        dish.name = name
    if payload.section is not None:
        dish.section = payload.section
    if price is not None:
        dish.price_cents = price
    db.commit()
    return _view_of(db, dish)


@router.delete("/dishes/{dish_id}", status_code=204)
def delete_dish(dish_id: str, db: Db) -> Response:
    dish = need_dish(db, dish_id)
    if dish.status == "on-menu":
        raise conflict("a dish on the menu can't be deleted; take it off the menu first")
    db.execute(delete(DishLineRow).where(DishLineRow.dish_id == dish.id))
    db.delete(dish)
    db.commit()
    return Response(status_code=204)


@router.get("/dishes/{dish_id}/dish-lines")
def dish_recipe(dish_id: str, db: Db) -> list[dict[str, Any]]:
    dish = need_dish(db, dish_id)
    return line_rows(db, dish_id=dish.id)


@router.post("/dishes/{dish_id}/publish")
def publish_dish(dish_id: str, db: Db) -> dict[str, Any]:
    dish = need_dish(db, dish_id)
    if dish.status != "draft":
        raise conflict(f"only a draft can go on the menu; this dish is {dish.status}")
    costs, counts = recipe_costs(db)
    if counts.get(dish.id, 0) == 0:
        raise conflict("a dish with no recipe can't go on the menu")
    margin = margin_percent(dish.price_cents, costs.get(dish.id, 0))
    if is_low_margin(margin):
        raise conflict(f"the margin is {margin}%, below the 65% floor, so it can't go on the menu")
    dish.status = "on-menu"
    db.commit()
    return _view_of(db, dish)


@router.post("/dishes/{dish_id}/retire")
def retire_dish(dish_id: str, db: Db) -> dict[str, Any]:
    dish = need_dish(db, dish_id)
    if dish.status == "retired":
        raise conflict("this dish is already retired")
    dish.status = "retired"
    db.commit()
    return _view_of(db, dish)


@router.post("/dishes/{dish_id}/rework")
def rework_dish(dish_id: str, db: Db) -> dict[str, Any]:
    dish = need_dish(db, dish_id)
    if dish.status == "draft":
        raise conflict("this dish is already a draft")
    dish.status = "draft"
    db.commit()
    return _view_of(db, dish)
