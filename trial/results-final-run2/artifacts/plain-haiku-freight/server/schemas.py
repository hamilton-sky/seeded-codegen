"""The request bodies (checked by Pydantic, strictly) and the answers. JSON names are camel case."""

from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, StrictBool, StrictFloat, StrictStr, StringConstraints
from pydantic.alias_generators import to_camel

Text = Annotated[StrictStr, StringConstraints(strip_whitespace=True, min_length=1)]
Positive = Annotated[StrictFloat, Field(gt=0)]
Priority = Literal["standard", "express"]


class Wire(BaseModel):
    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True, extra="ignore")


# ---- trucks


class TruckIn(Wire):
    plate: Text
    capacity_kg: Positive


class TruckPatch(Wire):
    plate: Text | None = None
    capacity_kg: Positive | None = None


class TruckOut(Wire):
    id: str
    plate: str
    capacity_kg: float
    status: str
    shipment_count: int


# ---- shipments


class ShipmentIn(Wire):
    reference: Text
    origin: Text
    destination: Text
    priority: Priority | None = None
    truck_id: Text


class ShipmentPatch(Wire):
    reference: Text | None = None
    origin: Text | None = None
    destination: Text | None = None
    priority: Priority | None = None
    truck_id: Text | None = None


class ShipmentOut(Wire):
    id: str
    reference: str
    origin: str
    destination: str
    priority: str
    truck_id: str
    status: str
    package_count: int
    fragile_count: int
    total_weight_kg: float
    total_volume_m3: float


class ShipmentPage(Wire):
    items: list[ShipmentOut]
    total: int


# ---- packages


class PackageIn(Wire):
    shipment_id: Text
    label: Text
    weight_kg: Positive
    length_cm: Positive
    width_cm: Positive
    height_cm: Positive
    fragile: StrictBool = False


class PackagePatch(Wire):
    label: Text | None = None
    weight_kg: Positive | None = None
    length_cm: Positive | None = None
    width_cm: Positive | None = None
    height_cm: Positive | None = None
    fragile: StrictBool | None = None


class PackageOut(Wire):
    id: str
    shipment_id: str
    label: str
    weight_kg: float
    length_cm: float
    width_cm: float
    height_cm: float
    fragile: bool
    volume_m3: float
