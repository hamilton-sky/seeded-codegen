from datetime import UTC, datetime
from typing import Annotated, Literal, Self

from pydantic import AwareDatetime, BaseModel, ConfigDict, Field, ValidationError, model_validator

Fuel = Literal["diesel", "petrol", "electric"]


class VanIn(BaseModel):
    model_config = ConfigDict(extra="ignore")

    plate: Annotated[str, Field(strict=True, pattern=r"^[A-Z0-9-]{2,10}$")]
    make: Annotated[str, Field(strict=True, min_length=1, max_length=60)]
    fuel: Fuel
    tankLitres: Annotated[float, Field(strict=True, ge=20, le=200)] | None = None

    @model_validator(mode="after")
    def check(self) -> Self:
        if not self.make.strip():
            raise ValueError("make must not be blank")
        if self.fuel == "electric" and self.tankLitres is not None:
            raise ValueError("an electric van has no tank: tankLitres must be left out")
        if self.fuel != "electric" and self.tankLitres is None:
            raise ValueError("tankLitres is required for a diesel or petrol van")
        return self


class ReadingIn(BaseModel):
    model_config = ConfigDict(extra="ignore")

    vanId: Annotated[str, Field(strict=True, min_length=1)]
    readAt: AwareDatetime
    odometerKm: Annotated[int, Field(strict=True, ge=0, le=2_000_000)]
    litres: Annotated[float, Field(strict=True, gt=0)] | None = None
    cost: Annotated[float, Field(strict=True, ge=0, le=1000)] | None = None
    driver: Annotated[str, Field(strict=True, min_length=2, max_length=80)]

    @model_validator(mode="after")
    def check(self) -> Self:
        if self.readAt > datetime.now(UTC):
            raise ValueError("readAt must not be in the future")
        if self.cost is not None and abs(self.cost * 100 - round(self.cost * 100)) > 1e-6:
            raise ValueError("cost must be in whole cents")
        if not self.driver.strip():
            raise ValueError("driver must not be blank")
        return self


def error_message(err: ValidationError) -> str:
    first = err.errors()[0]
    loc = [str(p) for p in first.get("loc", ()) if p != "body"]
    msg = str(first.get("msg", "invalid input"))
    return f"{'.'.join(loc)}: {msg}" if loc else msg
