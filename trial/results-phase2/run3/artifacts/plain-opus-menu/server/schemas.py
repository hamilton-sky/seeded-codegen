"""Pydantic request bodies."""

from __future__ import annotations

from decimal import Decimal
from typing import Annotated, Literal

from pydantic import AfterValidator, BaseModel, ConfigDict
from pydantic.alias_generators import to_camel


def _decimals(value: float, places: int) -> Decimal:
    d = Decimal(repr(value)) if isinstance(value, float) else Decimal(value)
    if not d.is_finite():
        raise ValueError("must be a finite number")
    exp = d.normalize().as_tuple().exponent
    if isinstance(exp, int) and exp < -places:
        raise ValueError(f"must have at most {places} decimals")
    return d


def _bounded(places: int, maximum: int) -> AfterValidator:
    def check(value: float) -> float:
        _decimals(value, places)
        if value <= 0:
            raise ValueError("must be more than 0")
        if value > maximum:
            raise ValueError(f"must be at most {maximum}")
        return value

    return AfterValidator(check)


def _name(value: str) -> str:
    value = value.strip()
    if not value:
        raise ValueError("must not be empty")
    if len(value) > 200:
        raise ValueError("must be at most 200 characters")
    return value


Name = Annotated[str, AfterValidator(_name)]
CostPerUnit = Annotated[float, _bounded(2, 1000)]
Price = Annotated[float, _bounded(2, 500)]
Quantity = Annotated[float, _bounded(3, 100)]
Unit = Literal["kg", "l", "each"]
Section = Literal["starter", "main", "dessert", "drink"]


class Body(BaseModel):
    model_config = ConfigDict(
        strict=True, extra="ignore", alias_generator=to_camel, populate_by_name=True
    )


class IngredientCreate(Body):
    name: Name
    unit: Unit
    cost_per_unit: CostPerUnit


class IngredientPatch(Body):
    name: Name | None = None
    unit: Unit | None = None
    cost_per_unit: CostPerUnit | None = None


class DishCreate(Body):
    name: Name
    section: Section
    price: Price


class DishPatch(Body):
    name: Name | None = None
    section: Section | None = None
    price: Price | None = None


class DishLineCreate(Body):
    dish_id: str
    ingredient_id: str
    quantity: Quantity


class DishLinePatch(Body):
    dish_id: str | None = None
    ingredient_id: str | None = None
    quantity: Quantity | None = None


def to_cents(value: float) -> int:
    return int((_decimals(value, 2) * 100).to_integral_value())


def to_milli(value: float) -> int:
    return int((_decimals(value, 3) * 1000).to_integral_value())


def reject_nulls(body: BaseModel) -> None:
    """A PATCH may leave a field out, but never set it to null."""
    from .errors import ApiError

    for field in body.model_fields_set:
        if getattr(body, field) is None:
            raise ApiError(400, f"{to_camel(field)}: must not be null")
