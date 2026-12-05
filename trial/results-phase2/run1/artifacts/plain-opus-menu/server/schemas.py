"""Pydantic models for request bodies (camelCase JSON)."""

from __future__ import annotations

import math
from decimal import Decimal
from typing import Annotated, Any, Literal

from pydantic import AfterValidator, BaseModel, ConfigDict, Field, field_validator

Unit = Literal["kg", "l", "each"]
Section = Literal["starter", "main", "dessert", "drink"]
UNITS: tuple[str, ...] = ("kg", "l", "each")
SECTIONS: tuple[str, ...] = ("starter", "main", "dessert", "drink")
STATUSES: tuple[str, ...] = ("draft", "on-menu", "retired")


def decimals_of(v: float) -> int:
    exp = Decimal(str(v)).normalize().as_tuple().exponent
    return max(0, -exp) if isinstance(exp, int) else 99


def _check_name(v: str) -> str:
    v = v.strip()
    if not v:
        raise ValueError("must not be empty")
    if len(v) > 200:
        raise ValueError("must be at most 200 characters")
    return v


def _range(maximum: float, places: int) -> Any:
    def check(v: float) -> float:
        if not math.isfinite(v):
            raise ValueError("must be a number")
        if v <= 0:
            raise ValueError("must be more than 0")
        if v > maximum:
            raise ValueError(f"must be at most {maximum:g}")
        if decimals_of(v) > places:
            raise ValueError(f"must have at most {places} decimals")
        return v

    return check


Name = Annotated[str, Field(strict=True), AfterValidator(_check_name)]
IngredientCost = Annotated[float, Field(strict=True), AfterValidator(_range(1000, 2))]
DishPrice = Annotated[float, Field(strict=True), AfterValidator(_range(500, 2))]
Quantity = Annotated[float, Field(strict=True), AfterValidator(_range(100, 3))]
Ref = Annotated[str, Field(strict=True, min_length=1)]


class _Body(BaseModel):
    model_config = ConfigDict(extra="ignore")


class _Patch(_Body):
    @field_validator("*", mode="before")
    @classmethod
    def _no_null(cls, v: Any) -> Any:
        if v is None:
            raise ValueError("must not be null")
        return v


class IngredientIn(_Body):
    name: Name
    unit: Unit
    costPerUnit: IngredientCost


class IngredientPatch(_Patch):
    name: Name | None = None
    unit: Unit | None = None
    costPerUnit: IngredientCost | None = None


class DishIn(_Body):
    name: Name
    section: Section
    price: DishPrice


class DishPatch(_Patch):
    name: Name | None = None
    section: Section | None = None
    price: DishPrice | None = None


class DishLineIn(_Body):
    dishId: Ref
    ingredientId: Ref
    quantity: Quantity


class DishLinePatch(_Patch):
    dishId: Ref | None = None
    ingredientId: Ref | None = None
    quantity: Quantity | None = None
