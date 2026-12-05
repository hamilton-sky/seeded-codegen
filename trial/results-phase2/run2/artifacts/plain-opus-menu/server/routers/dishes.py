"""/dishes and its moves."""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, Request, Response
from sqlalchemy import func, select
from sqlalchemy.orm import Session, selectinload

from ..db import get_session
from ..errors import conflict, not_found
from ..schemas import FLOOR, DishCreate, DishUpdate, dish_margin, dish_out, line_out
from ..tables import Dish, DishLine
from .common import boolean, choice, number, query

router = APIRouter()

SECTIONS = ("starter", "main", "dessert", "drink")
STATUSES = ("draft", "on-menu", "retired")


def load(session: Session, dish_id: str) -> Dish:
    dish = session.get(Dish, dish_id)
    if dish is None:
        raise not_found("dish")
    return dish


def name_taken(session: Session, name: str, own_id: str | None = None) -> bool:
    stmt = select(Dish.id).where(Dish.name == name)
    if own_id:
        stmt = stmt.where(Dish.id != own_id)
    return session.scalar(stmt) is not None


@router.get("")
async def list_dishes(
    request: Request, session: Session = Depends(get_session)
) -> list[dict[str, Any]]:
    stmt = (
        select(Dish)
        .options(selectinload(Dish.lines).selectinload(DishLine.ingredient))
        .order_by(Dish.created)
    )
    section = choice(request, "section", SECTIONS)
    if section:
        stmt = stmt.where(Dish.section == section)
    status = choice(request, "status", STATUSES)
    if status:
        stmt = stmt.where(Dish.status == status)
    q = query(request, "q")
    if q:
        stmt = stmt.where(func.lower(Dish.name).contains(q.lower(), autoescape=True))
    price_gte = number(request, "price.gte")
    price_lte = number(request, "price.lte")
    margin_gte = number(request, "margin.gte")
    margin_lt = number(request, "margin.lt")
    low = boolean(request, "lowMargin")
    if price_gte is not None:
        stmt = stmt.where(Dish.price_cents >= price_gte * 100)
    if price_lte is not None:
        stmt = stmt.where(Dish.price_cents <= price_lte * 100)
    out: list[dict[str, Any]] = []
    for dish in session.scalars(stmt):
        margin = dish_margin(dish)
        if margin_gte is not None and not margin >= margin_gte:
            continue
        if margin_lt is not None and not margin < margin_lt:
            continue
        if low is not None and (margin < FLOOR) != low:
            continue
        out.append(dish_out(dish))
    return out


@router.post("", status_code=201)
async def create_dish(
    body: DishCreate, session: Session = Depends(get_session)
) -> dict[str, Any]:
    if name_taken(session, body.name):
        raise conflict(f"a dish named {body.name!r} already exists")
    dish = Dish(
        name=body.name, section=body.section, price_cents=body.price, status="draft"
    )
    session.add(dish)
    session.commit()
    return dish_out(dish)


@router.get("/{dish_id}")
async def get_dish(dish_id: str, session: Session = Depends(get_session)) -> dict[str, Any]:
    return dish_out(load(session, dish_id))


@router.get("/{dish_id}/dish-lines")
async def dish_lines(
    dish_id: str, session: Session = Depends(get_session)
) -> list[dict[str, Any]]:
    return [line_out(line) for line in load(session, dish_id).lines]


@router.patch("/{dish_id}")
async def update_dish(
    dish_id: str, body: DishUpdate, session: Session = Depends(get_session)
) -> dict[str, Any]:
    dish = load(session, dish_id)
    if body.name is not None:
        if name_taken(session, body.name, dish.id):
            raise conflict(f"a dish named {body.name!r} already exists")
        dish.name = body.name
    if body.section is not None:
        dish.section = body.section
    if body.price is not None:
        dish.price_cents = body.price
    session.commit()
    return dish_out(dish)


@router.delete("/{dish_id}", status_code=204)
async def delete_dish(dish_id: str, session: Session = Depends(get_session)) -> Response:
    dish = load(session, dish_id)
    if dish.status == "on-menu":
        raise conflict("a dish on the menu can not be deleted: take it off the menu first")
    session.delete(dish)
    session.commit()
    return Response(status_code=204)


@router.post("/{dish_id}/publish")
async def publish(dish_id: str, session: Session = Depends(get_session)) -> dict[str, Any]:
    dish = load(session, dish_id)
    if dish.status != "draft":
        raise conflict(f"only a draft can be put on the menu (this dish is {dish.status})")
    if not dish.lines:
        raise conflict("a dish with no recipe can not go on the menu")
    margin = dish_margin(dish)
    if margin < FLOOR:
        raise conflict(f"the margin {margin}% is below the {FLOOR}% floor")
    dish.status = "on-menu"
    session.commit()
    return dish_out(dish)


@router.post("/{dish_id}/retire")
async def retire(dish_id: str, session: Session = Depends(get_session)) -> dict[str, Any]:
    dish = load(session, dish_id)
    if dish.status != "on-menu":
        raise conflict(f"only a dish on the menu can be retired (this dish is {dish.status})")
    dish.status = "retired"
    session.commit()
    return dish_out(dish)


@router.post("/{dish_id}/rework")
async def rework(dish_id: str, session: Session = Depends(get_session)) -> dict[str, Any]:
    dish = load(session, dish_id)
    if dish.status == "draft":
        raise conflict("this dish is already a draft")
    dish.status = "draft"
    session.commit()
    return dish_out(dish)
