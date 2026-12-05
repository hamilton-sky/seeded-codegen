"""Money and margin rules. Money is kept as whole cents and quantities as thousandths, so the
arithmetic is exact; rounding is half-up to the cent (costs) and to two decimals (margins)."""

from collections.abc import Sequence
from dataclasses import dataclass
from decimal import ROUND_HALF_UP, Decimal

from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.orm import Session

from .errors import ApiError
from .tables import DishLineRow, DishRow, IngredientRow

FLOOR = Decimal(65)
CENT = Decimal("1")
TWO_PLACES = Decimal("0.01")


def to_cents(value: float) -> int:
    return int(Decimal(repr(value)) * 100)


def to_thousandths(value: float) -> int:
    return int(Decimal(repr(value)) * 1000)


def dec(value: float) -> Decimal:
    return Decimal(repr(value))


def line_cost_cents(quantity_milli: int, cost_cents: int) -> int:
    value = Decimal(quantity_milli) * Decimal(cost_cents) / Decimal(1000)
    return int(value.quantize(CENT, rounding=ROUND_HALF_UP))


def margin_percent(price_cents: int, cost_cents: int) -> Decimal:
    value = Decimal(price_cents - cost_cents) * 100 / Decimal(price_cents)
    return value.quantize(TWO_PLACES, rounding=ROUND_HALF_UP)


def reject_nulls(body: BaseModel) -> None:
    """A PATCH may leave fields out, but not send them as null."""
    for name in body.model_fields_set:
        if getattr(body, name) is None:
            raise ApiError(400, f"{name} cannot be null")


def dish_totals(session: Session, dish_id: str | None = None) -> dict[str, tuple[int, int]]:
    """Per dish: (cost in cents, number of lines)."""
    stmt = select(DishLineRow.dish_id, DishLineRow.quantity_milli, IngredientRow.cost_cents).join(
        IngredientRow, IngredientRow.id == DishLineRow.ingredient_id
    )
    if dish_id is not None:
        stmt = stmt.where(DishLineRow.dish_id == dish_id)
    totals: dict[str, tuple[int, int]] = {}
    for did, quantity_milli, cost_cents in session.execute(stmt).all():
        cost_sum, count = totals.get(did, (0, 0))
        totals[did] = (cost_sum + line_cost_cents(quantity_milli, cost_cents), count + 1)
    return totals


def lines_with_cost(
    session: Session, dish_id: str | None = None, ingredient_id: str | None = None
) -> list[tuple[DishLineRow, int]]:
    """Recipe lines with their ingredient's cost per unit in cents."""
    stmt = select(DishLineRow, IngredientRow.cost_cents).join(
        IngredientRow, IngredientRow.id == DishLineRow.ingredient_id
    )
    if dish_id is not None:
        stmt = stmt.where(DishLineRow.dish_id == dish_id)
    if ingredient_id is not None:
        stmt = stmt.where(DishLineRow.ingredient_id == ingredient_id)
    return [(line, cost) for line, cost in session.execute(stmt).all()]


def line_json(line: DishLineRow, ingredient_cost_cents: int) -> dict[str, object]:
    return {
        "id": line.id,
        "dishId": line.dish_id,
        "ingredientId": line.ingredient_id,
        "quantity": line.quantity_milli / 1000,
        "lineCost": line_cost_cents(line.quantity_milli, ingredient_cost_cents) / 100,
    }


@dataclass(frozen=True)
class DishFigures:
    row: DishRow
    cost_cents: int
    line_count: int

    @property
    def margin(self) -> Decimal:
        return margin_percent(self.row.price_cents, self.cost_cents)

    @property
    def low_margin(self) -> bool:
        return self.margin < FLOOR

    def to_json(self) -> dict[str, object]:
        return {
            "id": self.row.id,
            "name": self.row.name,
            "section": self.row.section,
            "price": self.row.price_cents / 100,
            "cost": self.cost_cents / 100,
            "margin": float(self.margin),
            "lowMargin": self.low_margin,
            "lineCount": self.line_count,
            "status": self.row.status,
        }


def dish_figures(rows: Sequence[DishRow], totals: dict[str, tuple[int, int]]) -> list[DishFigures]:
    result: list[DishFigures] = []
    for row in rows:
        cost_cents, line_count = totals.get(row.id, (0, 0))
        result.append(DishFigures(row, cost_cents, line_count))
    return result
