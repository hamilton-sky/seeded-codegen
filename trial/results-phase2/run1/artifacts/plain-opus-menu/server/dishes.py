"""/dishes"""

from __future__ import annotations

import math
from decimal import Decimal
from typing import Any

from fastapi import APIRouter, Request, Response
from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session

from server.costing import (
    FLOOR,
    dish_totals,
    dish_view,
    line_view,
    margin_of,
    next_seq,
    one_dish_view,
    to_cents,
)
from server.db import Dish, DishLine, Ingredient
from server.deps import SessionDep
from server.errors import bad, conflict, not_found
from server.schemas import SECTIONS, STATUSES, DishIn, DishPatch

router = APIRouter()


def find(session: Session, dish_id: str) -> Dish:
    row = session.get(Dish, dish_id)
    if row is None:
        raise not_found(f"Dish {dish_id} not found")
    return row


def _name_taken(session: Session, name: str, except_id: str | None = None) -> None:
    stmt = select(Dish.id).where(func.lower(Dish.name) == name.lower())
    if except_id:
        stmt = stmt.where(Dish.id != except_id)
    if session.scalar(stmt) is not None:
        raise conflict(f"A dish named {name!r} already exists")


def _number(params: Any, key: str) -> Decimal | None:
    raw = params.get(key)
    if raw is None or raw.strip() == "":
        return None
    try:
        value = float(raw)
    except ValueError:
        raise bad(f"{key} must be a number") from None
    if not math.isfinite(value):
        raise bad(f"{key} must be a number")
    return Decimal(raw.strip())


@router.get("")
async def list_dishes(request: Request, session: SessionDep) -> list[dict[str, Any]]:
    params = request.query_params
    stmt = select(Dish).order_by(Dish.seq)
    section = params.get("section")
    if section:
        if section not in SECTIONS:
            raise bad("section must be one of " + ", ".join(SECTIONS))
        stmt = stmt.where(Dish.section == section)
    status = params.get("status")
    if status:
        if status not in STATUSES:
            raise bad("status must be one of " + ", ".join(STATUSES))
        stmt = stmt.where(Dish.status == status)
    low_raw = params.get("lowMargin")
    low: bool | None = None
    if low_raw:
        if low_raw.lower() not in ("true", "false"):
            raise bad("lowMargin must be true or false")
        low = low_raw.lower() == "true"
    price_gte = _number(params, "price.gte")
    price_lte = _number(params, "price.lte")
    margin_gte = _number(params, "margin.gte")
    margin_lt = _number(params, "margin.lt")
    q = (params.get("q") or "").strip().lower()

    rows = list(session.scalars(stmt).all())
    totals = dish_totals(session)
    out: list[dict[str, Any]] = []
    for d in rows:
        if q and q not in d.name.lower():
            continue
        price = Decimal(d.price_cents) / 100
        if price_gte is not None and price < price_gte:
            continue
        if price_lte is not None and price > price_lte:
            continue
        cost = totals.get(d.id, (0, 0))
        margin = margin_of(d.price_cents, cost[0])
        if margin_gte is not None and margin < margin_gte:
            continue
        if margin_lt is not None and margin >= margin_lt:
            continue
        if low is not None and (margin < FLOOR) != low:
            continue
        out.append(dish_view(d, cost))
    return out


@router.post("", status_code=201)
async def create_dish(body: DishIn, session: SessionDep) -> dict[str, Any]:
    _name_taken(session, body.name)
    row = Dish(
        seq=next_seq(session, Dish),
        name=body.name,
        section=body.section,
        price_cents=to_cents(body.price),
        status="draft",
    )
    session.add(row)
    session.commit()
    return one_dish_view(session, row)


@router.get("/{dish_id}")
async def get_dish(dish_id: str, session: SessionDep) -> dict[str, Any]:
    return one_dish_view(session, find(session, dish_id))


@router.get("/{dish_id}/dish-lines")
async def dish_lines_of(dish_id: str, session: SessionDep) -> list[dict[str, Any]]:
    find(session, dish_id)
    stmt = (
        select(DishLine, Ingredient)
        .join(Ingredient, Ingredient.id == DishLine.ingredient_id)
        .where(DishLine.dish_id == dish_id)
        .order_by(DishLine.seq)
    )
    return [line_view(line, ing) for line, ing in session.execute(stmt)]


@router.patch("/{dish_id}")
async def patch_dish(dish_id: str, body: DishPatch, session: SessionDep) -> dict[str, Any]:
    row = find(session, dish_id)
    if body.name is not None:
        _name_taken(session, body.name, row.id)
        row.name = body.name
    if body.section is not None:
        row.section = body.section
    if body.price is not None:
        row.price_cents = to_cents(body.price)
    session.commit()
    return one_dish_view(session, row)


@router.delete("/{dish_id}", status_code=204)
async def delete_dish(dish_id: str, session: SessionDep) -> Response:
    row = find(session, dish_id)
    if row.status == "on-menu":
        raise conflict("A dish on the menu can't be deleted: retire it or take it back to draft first")
    session.execute(delete(DishLine).where(DishLine.dish_id == row.id))
    session.delete(row)
    session.commit()
    return Response(status_code=204)


@router.post("/{dish_id}/publish")
async def publish(dish_id: str, session: SessionDep) -> dict[str, Any]:
    row = find(session, dish_id)
    if row.status != "draft":
        raise conflict(f"Only a draft can be put on the menu; this dish is {row.status}")
    view = one_dish_view(session, row)
    if view["lineCount"] == 0:
        raise conflict("A dish with no recipe can't be put on the menu")
    if view["lowMargin"]:
        raise conflict(f"The margin ({view['margin']}%) is below the 65% floor")
    row.status = "on-menu"
    session.commit()
    return one_dish_view(session, row)


@router.post("/{dish_id}/retire")
async def retire(dish_id: str, session: SessionDep) -> dict[str, Any]:
    row = find(session, dish_id)
    if row.status != "on-menu":
        raise conflict(f"Only a dish on the menu can be retired; this dish is {row.status}")
    row.status = "retired"
    session.commit()
    return one_dish_view(session, row)


@router.post("/{dish_id}/rework")
async def rework(dish_id: str, session: SessionDep) -> dict[str, Any]:
    row = find(session, dish_id)
    if row.status == "draft":
        raise conflict("This dish is already a draft")
    row.status = "draft"
    session.commit()
    return one_dish_view(session, row)
