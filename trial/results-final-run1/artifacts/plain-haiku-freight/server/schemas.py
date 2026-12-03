"""Pydantic request models (camelCase JSON) and the shared JSON helpers."""

from __future__ import annotations

from typing import Annotated, Any

from pydantic import BaseModel, ConfigDict, Field, StringConstraints, Strict
from pydantic.alias_generators import to_camel

Text = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1)]
Number = Annotated[float, Strict(), Field(gt=0, allow_inf_nan=False)]


class Body(BaseModel):
    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True, extra="ignore")


class TruckIn(Body):
    plate: Text
    capacity_kg: Number


class TruckPatch(Body):
    plate: Text | None = None
    capacity_kg: Number | None = None


class ShipmentIn(Body):
    reference: Text
    origin: Text
    destination: Text
    priority: str | None = None
    truck_id: Text


class ShipmentPatch(Body):
    reference: Text | None = None
    origin: Text | None = None
    destination: Text | None = None
    priority: str | None = None
    truck_id: Text | None = None


class PackageIn(Body):
    shipment_id: Text
    label: Text
    weight_kg: Number
    length_cm: Number
    width_cm: Number
    height_cm: Number
    fragile: Annotated[bool, Strict()] | None = None


class PackagePatch(Body):
    shipment_id: Text | None = None
    label: Text | None = None
    weight_kg: Number | None = None
    length_cm: Number | None = None
    width_cm: Number | None = None
    height_cm: Number | None = None
    fragile: Annotated[bool, Strict()] | None = None


def given(model: BaseModel) -> dict[str, Any]:
    """The fields the client actually sent, keyed by Python attribute name."""
    return model.model_dump(exclude_unset=True)
