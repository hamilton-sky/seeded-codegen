"""Money, quantity and margin rules. Money is kept as whole cents and quantities as thousandths."""

import math
from decimal import ROUND_HALF_UP, Decimal
from typing import Final

from sqlalchemy import select
from sqlalchemy.orm import Session

from server.errors import bad_request
from server.tables import DishLineRow, IngredientRow

MARGIN_FLOOR: Final = 65
UNITS: Final = ("kg", "l", "each")
SECTIONS: Final = ("starter", "main", "dessert", "drink")
STATUSES: Final = ("draft", "on-menu", "retired")


def _as_decimal(value: float | int, field: str) -> Decimal:
    if isinstance(value, float):
        if not math.isfinite(value):
            raise bad_request(f"{field} must be a number")
        return Decimal(repr(value))
    return Decimal(value)


def money_to_cents(value: float | int, field: str, max_euros: int) -> int:
    d = _as_decimal(value, field)
    if d <= 0 or d > max_euros:
        raise bad_request(f"{field} must be more than 0 and at most {max_euros}")
    cents = d * 100
    if cents != cents.to_integral_value():
        raise bad_request(f"{field} can have at most two decimals")
    return int(cents)


def quantity_to_milli(value: float | int, field: str = "quantity") -> int:
    d = _as_decimal(value, field)
    if d <= 0 or d > 100:
        raise bad_request(f"{field} must be more than 0 and at most 100")
    milli = d * 1000
    if milli != milli.to_integral_value():
        raise bad_request(f"{field} can have at most three decimals")
    return int(milli)


def line_cost_cents(quantity_milli: int, cost_cents: int) -> int:
    """quantity x unit price, rounded half up to the cent."""
    return (quantity_milli * cost_cents + 500) // 1000


def margin_percent(price_cents: int, cost_cents: int) -> Decimal:
    """What we keep, as a percentage of the price, rounded to two decimals."""
    raw = Decimal(price_cents - cost_cents) * 100 / Decimal(price_cents)
    return raw.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)


def is_low_margin(margin: Decimal) -> bool:
    return margin < MARGIN_FLOOR


def recipe_costs(session: Session) -> tuple[dict[str, int], dict[str, int]]:
    """Cost in cents and line count for every dish that has lines."""
    rows = session.execute(
        select(DishLineRow.dish_id, DishLineRow.quantity_milli, IngredientRow.cost_cents).join(
            IngredientRow, IngredientRow.id == DishLineRow.ingredient_id
        )
    ).all()
    costs: dict[str, int] = {}
    counts: dict[str, int] = {}
    for dish_id, quantity_milli, cost_cents in rows:
        costs[dish_id] = costs.get(dish_id, 0) + line_cost_cents(quantity_milli, cost_cents)
        counts[dish_id] = counts.get(dish_id, 0) + 1
    return costs, counts


def euros(cents: int) -> float:
    return cents / 100
