from __future__ import annotations

from decimal import Decimal, InvalidOperation
from typing import Any

from fastapi import APIRouter, Request, Response
from sqlalchemy import delete, func, select

from ..db import Dish, DishLine, Ingredient
from ..errors import ApiError
from ..logic import (
    FLOOR,
    by_insertion,
    dish_costs,
    dish_json,
    get_or_404,
    line_json,
    margin,
    name_taken,
    one_dish_json,
    session,
)
from ..schemas import DishCreate, DishPatch, reject_nulls, to_cents

router = APIRouter()
SECTIONS = ("starter", "main", "dessert", "drink")
STATUSES = ("draft", "on-menu", "retired")


def _number(params: Any, key: str) -> Decimal | None:
    raw = params.get(key)
    if raw is None or raw == "":
        return None
    try:
        value = Decimal(raw)
    except InvalidOperation:
        raise ApiError(400, f"{key}: must be a number") from None
    if not value.is_finite():
        raise ApiError(400, f"{key}: must be a number")
    return value


@router.get("")
async def list_dishes(request: Request) -> list[dict[str, Any]]:
    params = request.query_params
    section = params.get("section") or None
    status = params.get("status") or None
    low = params.get("lowMargin") or None
    if section is not None and section not in SECTIONS:
        raise ApiError(400, "section: must be one of " + ", ".join(SECTIONS))
    if status is not None and status not in STATUSES:
        raise ApiError(400, "status: must be one of " + ", ".join(STATUSES))
    if low is not None and low not in ("true", "false"):
        raise ApiError(400, "lowMargin: must be true or false")
    price_gte = _number(params, "price.gte")
    price_lte = _number(params, "price.lte")
    margin_gte = _number(params, "margin.gte")
    margin_lt = _number(params, "margin.lt")
    q = (params.get("q") or "").strip().lower()

    with session(request) as s:
        stmt = select(Dish).order_by(by_insertion())
        if section:
            stmt = stmt.where(Dish.section == section)
        if status:
            stmt = stmt.where(Dish.status == status)
        if q:
            stmt = stmt.where(func.lower(Dish.name).contains(q))
        costs = dish_costs(s)
        out: list[dict[str, Any]] = []
        for d in s.scalars(stmt):
            cost, count = costs.get(d.id, (0, 0))
            price = Decimal(d.price_cents) / 100
            m = margin(d.price_cents, cost)
            if price_gte is not None and price < price_gte:
                continue
            if price_lte is not None and price > price_lte:
                continue
            if margin_gte is not None and m < margin_gte:
                continue
            if margin_lt is not None and m >= margin_lt:
                continue
            if low is not None and (m < FLOOR) != (low == "true"):
                continue
            out.append(dish_json(d, cost, count))
        return out


@router.post("", status_code=201)
async def create_dish(request: Request, body: DishCreate) -> dict[str, Any]:
    with session(request) as s:
        if name_taken(s, Dish, body.name, None):
            raise ApiError(409, f"a dish named {body.name!r} already exists")
        row = Dish(
            name=body.name, section=body.section, price_cents=to_cents(body.price), status="draft"
        )
        s.add(row)
        s.commit()
        return dish_json(row, 0, 0)


@router.get("/{id}")
async def get_dish(request: Request, id: str) -> dict[str, Any]:
    with session(request) as s:
        return one_dish_json(s, get_or_404(s, Dish, id, "dish"))


@router.get("/{id}/dish-lines")
async def get_dish_lines(request: Request, id: str) -> list[dict[str, Any]]:
    with session(request) as s:
        get_or_404(s, Dish, id, "dish")
        stmt = (
            select(DishLine, Ingredient)
            .join(Ingredient, DishLine.ingredient_id == Ingredient.id)
            .where(DishLine.dish_id == id)
            .order_by(by_insertion("dish_lines"))
        )
        return [line_json(line, ing) for line, ing in s.execute(stmt).all()]


@router.patch("/{id}")
async def patch_dish(request: Request, id: str, body: DishPatch) -> dict[str, Any]:
    with session(request) as s:
        row = get_or_404(s, Dish, id, "dish")
        reject_nulls(body)
        if body.name is not None:
            if name_taken(s, Dish, body.name, id):
                raise ApiError(409, f"a dish named {body.name!r} already exists")
            row.name = body.name
        if body.section is not None:
            row.section = body.section
        if body.price is not None:
            row.price_cents = to_cents(body.price)
        s.commit()
        return one_dish_json(s, row)


@router.delete("/{id}", status_code=204)
async def delete_dish(request: Request, id: str) -> Response:
    with session(request) as s:
        row = get_or_404(s, Dish, id, "dish")
        if row.status == "on-menu":
            raise ApiError(409, "a dish on the menu can't be deleted: retire it or rework it first")
        s.execute(delete(DishLine).where(DishLine.dish_id == id))
        s.delete(row)
        s.commit()
        return Response(status_code=204)


@router.post("/{id}/publish")
async def publish_dish(request: Request, id: str) -> dict[str, Any]:
    with session(request) as s:
        row = get_or_404(s, Dish, id, "dish")
        if row.status != "draft":
            raise ApiError(409, f"only a draft can be put on the menu (this dish is {row.status})")
        cost, count = dish_costs(s, [id]).get(id, (0, 0))
        if count == 0:
            raise ApiError(409, "a dish with no recipe can't be put on the menu")
        m = margin(row.price_cents, cost)
        if m < FLOOR:
            raise ApiError(
                409, f"the margin ({m}%) is below the {FLOOR}% floor: this dish can't go on the menu"
            )
        row.status = "on-menu"
        s.commit()
        return dish_json(row, cost, count)


@router.post("/{id}/retire")
async def retire_dish(request: Request, id: str) -> dict[str, Any]:
    with session(request) as s:
        row = get_or_404(s, Dish, id, "dish")
        if row.status == "retired":
            raise ApiError(409, "this dish is already retired")
        row.status = "retired"
        s.commit()
        return one_dish_json(s, row)


@router.post("/{id}/rework")
async def rework_dish(request: Request, id: str) -> dict[str, Any]:
    with session(request) as s:
        row = get_or_404(s, Dish, id, "dish")
        if row.status == "draft":
            raise ApiError(409, "this dish is already a draft")
        row.status = "draft"
        s.commit()
        return one_dish_json(s, row)
