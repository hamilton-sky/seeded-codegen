"""Pydantic request bodies. JSON names are camel case."""

from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, StrictBool, StrictStr, StringConstraints
from pydantic.alias_generators import to_camel

from server.errors import bad_request

Text = Annotated[StrictStr, StringConstraints(strip_whitespace=True, min_length=1)]
Positive = Annotated[float, Field(strict=True, gt=0, allow_inf_nan=False)]
Priority = Literal["standard", "express"]


class Body(BaseModel):
    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True, extra="ignore")

    def reject_nulls(self) -> None:
        """A field sent explicitly as null in a change is bad input."""
        for name in self.model_fields_set:
            if getattr(self, name) is None:
                alias = type(self).model_fields[name].alias or name
                raise bad_request(f"{alias}: must not be null")


class TruckCreate(Body):
    plate: Text
    capacity_kg: Positive


class TruckUpdate(Body):
    plate: Text | None = None
    capacity_kg: Positive | None = None


class ShipmentCreate(Body):
    reference: Text
    origin: Text
    destination: Text
    priority: Priority = "standard"
    truck_id: Text


class ShipmentUpdate(Body):
    reference: Text | None = None
    origin: Text | None = None
    destination: Text | None = None
    priority: Priority | None = None
    truck_id: Text | None = None


class PackageCreate(Body):
    shipment_id: Text
    label: Text
    weight_kg: Positive
    length_cm: Positive
    width_cm: Positive
    height_cm: Positive
    fragile: StrictBool = False


class PackageUpdate(Body):
    shipment_id: Text | None = None
    label: Text | None = None
    weight_kg: Positive | None = None
    length_cm: Positive | None = None
    width_cm: Positive | None = None
    height_cm: Positive | None = None
    fragile: StrictBool | None = None
