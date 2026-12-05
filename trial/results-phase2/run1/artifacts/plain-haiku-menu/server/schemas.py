import math
from decimal import Decimal
from typing import Annotated, Literal

from pydantic import AfterValidator, BaseModel, ConfigDict, Field, StringConstraints, Strict
from pydantic.alias_generators import to_camel

Unit = Literal["kg", "l", "each"]
Section = Literal["starter", "main", "dessert", "drink"]
DishStatus = Literal["draft", "on-menu", "retired"]


def _check_cents(value: float) -> float:
    if not math.isfinite(value):
        raise ValueError("must be a finite number")
    if Decimal(repr(value)).as_tuple().exponent < -2:
        raise ValueError("must have at most 2 decimal places")
    return value


def _check_thousandths(value: float) -> float:
    if not math.isfinite(value):
        raise ValueError("must be a finite number")
    if Decimal(repr(value)).as_tuple().exponent < -3:
        raise ValueError("must have at most 3 decimal places")
    return value


Name = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=200)]
Ref = Annotated[str, StringConstraints(min_length=1, max_length=100)]
CostPerUnit = Annotated[float, Strict(), Field(gt=0, le=1000), AfterValidator(_check_cents)]
Price = Annotated[float, Strict(), Field(gt=0, le=500), AfterValidator(_check_cents)]
Quantity = Annotated[float, Strict(), Field(gt=0, le=100), AfterValidator(_check_thousandths)]


class Body(BaseModel):
    """Request bodies are camel case on the wire; extra fields (such as a status) are ignored."""

    model_config = ConfigDict(
        alias_generator=to_camel,
        validate_by_name=True,
        validate_by_alias=True,
        extra="ignore",
    )


class IngredientIn(Body):
    name: Name
    unit: Unit
    cost_per_unit: CostPerUnit


class IngredientPatch(Body):
    name: Name | None = None
    unit: Unit | None = None
    cost_per_unit: CostPerUnit | None = None


class DishIn(Body):
    name: Name
    section: Section
    price: Price


class DishPatch(Body):
    name: Name | None = None
    section: Section | None = None
    price: Price | None = None


class DishLineIn(Body):
    dish_id: Ref
    ingredient_id: Ref
    quantity: Quantity


class DishLinePatch(Body):
    dish_id: Ref | None = None
    ingredient_id: Ref | None = None
    quantity: Quantity | None = None
