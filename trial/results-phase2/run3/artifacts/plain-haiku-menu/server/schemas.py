"""Request bodies. Pydantic answers 400 on a wrong or missing field; numbers are checked in domain.py."""

from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, StrictFloat, StrictInt, StrictStr

Number = StrictInt | StrictFloat
Unit = Literal["kg", "l", "each"]
Section = Literal["starter", "main", "dessert", "drink"]


class _Body(BaseModel):
    model_config = ConfigDict(populate_by_name=True, extra="ignore")


class IngredientIn(_Body):
    name: StrictStr
    unit: Unit
    cost_per_unit: Number = Field(alias="costPerUnit")


class IngredientPatch(_Body):
    name: StrictStr | None = None
    unit: Unit | None = None
    cost_per_unit: Number | None = Field(default=None, alias="costPerUnit")


class DishIn(_Body):
    name: StrictStr
    section: Section
    price: Number


class DishPatch(_Body):
    name: StrictStr | None = None
    section: Section | None = None
    price: Number | None = None


class DishLineIn(_Body):
    dish_id: StrictStr = Field(alias="dishId")
    ingredient_id: StrictStr = Field(alias="ingredientId")
    quantity: Number


class DishLinePatch(_Body):
    ingredient_id: StrictStr | None = Field(default=None, alias="ingredientId")
    quantity: Number | None = None
