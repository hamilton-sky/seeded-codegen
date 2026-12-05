"""Pydantic request models and the costing rules."""

from __future__ import annotations

from collections.abc import Callable
from decimal import ROUND_HALF_UP, Decimal, InvalidOperation
from typing import Annotated, Any, Literal

from pydantic import BaseModel, BeforeValidator, ConfigDict, model_validator
from pydantic.alias_generators import to_camel

from .tables import Dish, DishLine, Ingredient

FLOOR = Decimal(65)
Unit = Literal["kg", "l", "each"]
Section = Literal["starter", "main", "dessert", "drink"]


def to_decimal(value: object, label: str) -> Decimal:
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        raise ValueError(f"{label} must be a number")
    try:
        d = Decimal(str(value))
    except InvalidOperation as exc:
        raise ValueError(f"{label} must be a number") from exc
    if not d.is_finite():
        raise ValueError(f"{label} must be a number")
    return d


def scaled(label: str, places: int, maximum: int) -> Callable[[object], int]:
    """Validate a positive number with at most `places` decimals, return it scaled to an int."""

    def check(value: object) -> int:
        d = to_decimal(value, label)
        if d <= 0:
            raise ValueError(f"{label} must be more than 0")
        if d > maximum:
            raise ValueError(f"{label} must be at most {maximum}")
        exp = d.normalize().as_tuple().exponent
        if isinstance(exp, int) and exp < -places:
            raise ValueError(f"{label} must have at most {places} decimals")
        return int(d.scaleb(places))

    return check


def text(label: str) -> Callable[[object], str]:
    def check(value: object) -> str:
        if not isinstance(value, str):
            raise ValueError(f"{label} must be text")
        v = value.strip()
        if not v:
            raise ValueError(f"{label} is required")
        if len(v) > 200:
            raise ValueError(f"{label} must be at most 200 characters")
        return v

    return check


def ref(label: str) -> Callable[[object], str]:
    def check(value: object) -> str:
        if not isinstance(value, str) or not value.strip():
            raise ValueError(f"{label} must be an id")
        return value.strip()

    return check


class Body(BaseModel):
    model_config = ConfigDict(
        alias_generator=to_camel, populate_by_name=True, extra="ignore"
    )


class PartialBody(Body):
    @model_validator(mode="before")
    @classmethod
    def no_nulls(cls, data: Any) -> Any:
        if isinstance(data, dict):
            for key, value in data.items():
                if value is None and key in {
                    f.alias or n for n, f in cls.model_fields.items()
                }:
                    raise ValueError(f"{key} can not be null")
        return data


IngName = Annotated[str, BeforeValidator(text("name"))]
Cost = Annotated[int, BeforeValidator(scaled("costPerUnit", 2, 1000))]
Price = Annotated[int, BeforeValidator(scaled("price", 2, 500))]
Qty = Annotated[int, BeforeValidator(scaled("quantity", 3, 100))]


class IngredientCreate(Body):
    name: IngName
    unit: Unit
    cost_per_unit: Cost


class IngredientUpdate(PartialBody):
    name: IngName | None = None
    unit: Unit | None = None
    cost_per_unit: Cost | None = None


class DishCreate(Body):
    name: IngName
    section: Section
    price: Price


class DishUpdate(PartialBody):
    name: IngName | None = None
    section: Section | None = None
    price: Price | None = None


class LineCreate(Body):
    dish_id: Annotated[str, BeforeValidator(ref("dishId"))]
    ingredient_id: Annotated[str, BeforeValidator(ref("ingredientId"))]
    quantity: Qty


class LineUpdate(PartialBody):
    dish_id: Annotated[str, BeforeValidator(ref("dishId"))] | None = None
    ingredient_id: Annotated[str, BeforeValidator(ref("ingredientId"))] | None = None
    quantity: Qty | None = None


# ---- output ----


def num(value: int, places: int) -> int | float:
    unit: int = 10**places
    if value % unit == 0:
        return value // unit
    return float(Decimal(value).scaleb(-places))


def line_cost_cents(line: DishLine) -> int:
    raw = Decimal(line.quantity_milli * line.ingredient.cost_cents) / 1000
    return int(raw.quantize(Decimal(1), rounding=ROUND_HALF_UP))


def dish_cost_cents(dish: Dish) -> int:
    return sum(line_cost_cents(line) for line in dish.lines)


def margin_of(price_cents: int, cost_cents: int) -> Decimal:
    raw = Decimal(price_cents - cost_cents) * 100 / Decimal(price_cents)
    return raw.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)


def dish_margin(dish: Dish) -> Decimal:
    return margin_of(dish.price_cents, dish_cost_cents(dish))


def ingredient_out(ing: Ingredient) -> dict[str, Any]:
    return {
        "id": ing.id,
        "name": ing.name,
        "unit": ing.unit,
        "costPerUnit": num(ing.cost_cents, 2),
    }


def dish_out(dish: Dish) -> dict[str, Any]:
    cost = dish_cost_cents(dish)
    margin = margin_of(dish.price_cents, cost)
    m = float(margin)
    return {
        "id": dish.id,
        "name": dish.name,
        "section": dish.section,
        "price": num(dish.price_cents, 2),
        "cost": num(cost, 2),
        "margin": int(m) if m == int(m) else m,
        "lowMargin": margin < FLOOR,
        "lineCount": len(dish.lines),
        "status": dish.status,
    }


def line_out(line: DishLine) -> dict[str, Any]:
    return {
        "id": line.id,
        "dishId": line.dish_id,
        "ingredientId": line.ingredient_id,
        "quantity": num(line.quantity_milli, 3),
        "lineCost": num(line_cost_cents(line), 2),
    }
