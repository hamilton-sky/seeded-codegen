"""Pydantic models that check request bodies, and the money and quantity arithmetic they need."""

from decimal import Decimal
from typing import Literal

from pydantic import BaseModel, ConfigDict, StrictFloat, StrictStr, field_validator

UNITS = ("kg", "l", "each")
SECTIONS = ("starter", "main", "dessert", "drink")
STATUSES = ("draft", "on-menu", "retired")
MARGIN_FLOOR = 65


def scaled_int(value: float, places: int) -> int | None:
    """`value` times 10**places as an integer, or None if it has more decimal places than that."""
    scaled = Decimal(repr(value)) * (10**places)
    if scaled != scaled.to_integral_value():
        return None
    return int(scaled)


class IngredientIn(BaseModel):
    model_config = ConfigDict(extra="ignore")

    name: StrictStr
    unit: Literal["kg", "l", "each"]
    costPerUnit: StrictFloat

    @field_validator("name")
    @classmethod
    def _name(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("name must not be empty")
        return value

    @field_validator("costPerUnit")
    @classmethod
    def _cost(cls, value: float) -> float:
        if not 0 < value <= 1000:
            raise ValueError("costPerUnit must be more than 0 and at most 1000")
        if scaled_int(value, 2) is None:
            raise ValueError("costPerUnit must be in whole cents")
        return value


class DishIn(BaseModel):
    model_config = ConfigDict(extra="ignore")

    name: StrictStr
    section: Literal["starter", "main", "dessert", "drink"]
    price: StrictFloat

    @field_validator("name")
    @classmethod
    def _name(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("name must not be empty")
        return value

    @field_validator("price")
    @classmethod
    def _price(cls, value: float) -> float:
        if not 0 < value <= 500:
            raise ValueError("price must be more than 0 and at most 500")
        if scaled_int(value, 2) is None:
            raise ValueError("price must be in whole cents")
        return value


class DishLineIn(BaseModel):
    model_config = ConfigDict(extra="ignore")

    dishId: StrictStr
    ingredientId: StrictStr
    quantity: StrictFloat

    @field_validator("dishId", "ingredientId")
    @classmethod
    def _ids(cls, value: str) -> str:
        if not value:
            raise ValueError("must not be empty")
        return value

    @field_validator("quantity")
    @classmethod
    def _quantity(cls, value: float) -> float:
        if not 0 < value <= 100:
            raise ValueError("quantity must be more than 0 and at most 100")
        if scaled_int(value, 3) is None:
            raise ValueError("quantity may have at most three decimals")
        return value


def line_cost_cents(quantity_milli: int, cost_cents: int) -> int:
    """Quantity (thousandths) times unit cost (cents), rounded half up to whole cents."""
    return (quantity_milli * cost_cents + 500) // 1000


def margin_percent(price_cents: int, cost_cents: int) -> float:
    """What we keep, as a percentage of the price, rounded to two decimals."""
    margin = Decimal(price_cents - cost_cents) * 100 / Decimal(price_cents)
    return float(margin.quantize(Decimal("0.01")))
