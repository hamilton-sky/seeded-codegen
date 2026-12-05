"""Cost, margin and the JSON views of rows."""

from __future__ import annotations

from collections.abc import Iterable
from decimal import ROUND_HALF_UP, Decimal
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from server.db import Dish, DishLine, Ingredient

FLOOR = Decimal(65)


def to_cents(v: float) -> int:
    return int((Decimal(str(v)) * 100).to_integral_value(ROUND_HALF_UP))


def to_milli(v: float) -> int:
    return int((Decimal(str(v)) * 1000).to_integral_value(ROUND_HALF_UP))


def euros(cents: int) -> float | int:
    d = Decimal(cents) / 100
    return int(d) if d == d.to_integral_value() else float(d)


def qty(milli: int) -> float | int:
    d = Decimal(milli) / 1000
    return int(d) if d == d.to_integral_value() else float(d)


def line_cost_cents(quantity_milli: int, cost_cents: int) -> int:
    return (quantity_milli * cost_cents + 500) // 1000


def margin_of(price_cents: int, cost_cents: int) -> Decimal:
    m = Decimal((price_cents - cost_cents) * 100) / Decimal(price_cents)
    return m.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)


def next_seq(session: Session, model: type[Ingredient | Dish | DishLine]) -> int:
    current = session.scalar(select(func.max(model.seq)))
    return (current or 0) + 1


def ingredient_view(i: Ingredient) -> dict[str, Any]:
    return {"id": i.id, "name": i.name, "unit": i.unit, "costPerUnit": euros(i.cost_cents)}


def line_view(line: DishLine, ingredient: Ingredient) -> dict[str, Any]:
    return {
        "id": line.id,
        "dishId": line.dish_id,
        "ingredientId": line.ingredient_id,
        "quantity": qty(line.quantity_milli),
        "lineCost": euros(line_cost_cents(line.quantity_milli, ingredient.cost_cents)),
    }


def dish_totals(session: Session, dish_ids: Iterable[str] | None = None) -> dict[str, tuple[int, int]]:
    """dish id -> (cost in cents, line count)."""
    stmt = select(DishLine.dish_id, DishLine.quantity_milli, Ingredient.cost_cents).join(
        Ingredient, Ingredient.id == DishLine.ingredient_id
    )
    if dish_ids is not None:
        stmt = stmt.where(DishLine.dish_id.in_(list(dish_ids)))
    totals: dict[str, tuple[int, int]] = {}
    for dish_id, q, c in session.execute(stmt):
        cost, count = totals.get(dish_id, (0, 0))
        totals[dish_id] = (cost + line_cost_cents(q, c), count + 1)
    return totals


def dish_view(d: Dish, totals: tuple[int, int]) -> dict[str, Any]:
    cost, count = totals
    margin = margin_of(d.price_cents, cost)
    m: float | int = float(margin)
    if margin == margin.to_integral_value():
        m = int(margin)
    return {
        "id": d.id,
        "name": d.name,
        "section": d.section,
        "price": euros(d.price_cents),
        "cost": euros(cost),
        "margin": m,
        "lowMargin": margin < FLOOR,
        "lineCount": count,
        "status": d.status,
    }


def one_dish_view(session: Session, d: Dish) -> dict[str, Any]:
    return dish_view(d, dish_totals(session, [d.id]).get(d.id, (0, 0)))
