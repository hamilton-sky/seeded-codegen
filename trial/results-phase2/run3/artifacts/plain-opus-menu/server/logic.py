"""Costing rules and JSON shapes."""

from __future__ import annotations

from collections import defaultdict
from decimal import ROUND_HALF_UP, Decimal
from typing import Any

from fastapi import Request
from sqlalchemy import func, literal_column, select
from sqlalchemy.orm import Session

from .db import Dish, DishLine, Ingredient
from .errors import ApiError

FLOOR = Decimal(65)


def session(request: Request) -> Session:
    maker = request.app.state.sessionmaker
    s: Session = maker()
    return s


def line_cost_cents(quantity_milli: int, cost_cents: int) -> int:
    return (quantity_milli * cost_cents + 500) // 1000


def margin(price_cents: int, cost_cents: int) -> Decimal:
    raw = Decimal(price_cents - cost_cents) * 100 / Decimal(price_cents)
    return raw.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)


def euros(cents: int) -> float:
    return cents / 100


def ingredient_json(i: Ingredient) -> dict[str, Any]:
    return {"id": i.id, "name": i.name, "unit": i.unit, "costPerUnit": euros(i.cost_cents)}


def line_json(line: DishLine, ingredient: Ingredient) -> dict[str, Any]:
    return {
        "id": line.id,
        "dishId": line.dish_id,
        "ingredientId": line.ingredient_id,
        "quantity": line.quantity_milli / 1000,
        "lineCost": euros(line_cost_cents(line.quantity_milli, ingredient.cost_cents)),
    }


def dish_costs(s: Session, dish_ids: list[str] | None = None) -> dict[str, tuple[int, int]]:
    """dish id -> (cost in cents, line count)."""
    stmt = select(DishLine, Ingredient).join(Ingredient, DishLine.ingredient_id == Ingredient.id)
    if dish_ids is not None:
        stmt = stmt.where(DishLine.dish_id.in_(dish_ids))
    out: dict[str, list[int]] = defaultdict(lambda: [0, 0])
    for line, ing in s.execute(stmt).all():
        acc = out[line.dish_id]
        acc[0] += line_cost_cents(line.quantity_milli, ing.cost_cents)
        acc[1] += 1
    return {k: (v[0], v[1]) for k, v in out.items()}


def dish_json(d: Dish, cost_cents: int, line_count: int) -> dict[str, Any]:
    m = margin(d.price_cents, cost_cents)
    return {
        "id": d.id,
        "name": d.name,
        "section": d.section,
        "price": euros(d.price_cents),
        "cost": euros(cost_cents),
        "margin": float(m),
        "lowMargin": m < FLOOR,
        "lineCount": line_count,
        "status": d.status,
    }


def one_dish_json(s: Session, d: Dish) -> dict[str, Any]:
    cost, count = dish_costs(s, [d.id]).get(d.id, (0, 0))
    return dish_json(d, cost, count)


def by_insertion(table: str | None = None) -> Any:
    return literal_column(f"{table}.rowid" if table else "rowid")


def name_taken(s: Session, model: type[Ingredient | Dish], name: str, own: str | None) -> bool:
    stmt = select(model.id).where(func.lower(model.name) == name.lower())
    if own is not None:
        stmt = stmt.where(model.id != own)
    return s.execute(stmt).first() is not None


def get_or_404[T: (Ingredient, Dish, DishLine)](s: Session, model: type[T], id: str, what: str) -> T:
    row = s.get(model, id)
    if row is None:
        raise ApiError(404, f"{what} not found")
    return row
