"""Pydantic request bodies."""

from __future__ import annotations

from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, StrictBool, StringConstraints
from pydantic.alias_generators import to_camel

Text = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, strict=True)]
Positive = Annotated[float, Field(gt=0, strict=True, allow_inf_nan=False)]
Priority = Literal["standard", "express"]


class Body(BaseModel):
    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True, extra="ignore")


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


def changes(body: Body) -> dict[str, object]:
    """The fields a PATCH body sets; a null for any of them is refused."""
    from server.errors import bad_request

    out: dict[str, object] = {}
    for name in body.model_fields_set:
        value = getattr(body, name)
        if value is None:
            raise bad_request(f"{to_camel(name)} may not be null")
        out[name] = value
    return out
