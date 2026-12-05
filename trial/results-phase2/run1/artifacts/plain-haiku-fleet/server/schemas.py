"""Request bodies, checked by Pydantic, and the helpers that read them."""

from datetime import UTC, datetime
from typing import Literal, Self

from fastapi import Request
from pydantic import (
    AwareDatetime,
    BaseModel,
    ConfigDict,
    Field,
    ValidationError,
    field_validator,
    model_validator,
)

from .errors import ApiError

FUELS: tuple[str, ...] = ("diesel", "petrol", "electric")


class VanIn(BaseModel):
    model_config = ConfigDict(extra="ignore")

    plate: str = Field(min_length=2, max_length=10, pattern=r"^[A-Z0-9-]+$")
    make: str = Field(min_length=1, max_length=60)
    fuel: Literal["diesel", "petrol", "electric"]
    tankLitres: float | None = None

    @model_validator(mode="after")
    def tank_matches_fuel(self) -> Self:
        if self.fuel == "electric":
            if self.tankLitres is not None:
                raise ValueError("an electric van has no tank")
        elif self.tankLitres is None:
            raise ValueError("a diesel or petrol van needs tankLitres")
        elif not 20 <= self.tankLitres <= 200:
            raise ValueError("tankLitres must be from 20 to 200")
        return self


class ReadingIn(BaseModel):
    model_config = ConfigDict(extra="ignore")

    vanId: str = Field(min_length=1)
    readAt: AwareDatetime
    odometerKm: int = Field(ge=0, le=2_000_000)
    litres: float | None = Field(default=None, gt=0)
    cost: float | None = Field(default=None, ge=0, le=1000)
    driver: str = Field(min_length=2, max_length=80)

    @field_validator("readAt")
    @classmethod
    def not_in_future(cls, value: datetime) -> datetime:
        if value > datetime.now(UTC):
            raise ValueError("readAt is in the future")
        return value

    @field_validator("cost")
    @classmethod
    def whole_cents(cls, value: float | None) -> float | None:
        if value is not None and abs(value * 100 - round(value * 100)) > 1e-6:
            raise ValueError("cost must be in whole cents")
        return value


def validation_message(error: ValidationError) -> str:
    first = error.errors()[0]
    location = ".".join(str(part) for part in first["loc"])
    message = first["msg"]
    if message.startswith("Value error, "):
        message = message[len("Value error, ") :]
    return f"{location}: {message}" if location else message


def parse_model[M: BaseModel](model: type[M], data: dict[str, object]) -> M:
    try:
        return model.model_validate(data)
    except ValidationError as error:
        raise ApiError(400, validation_message(error)) from error


async def read_body(request: Request) -> dict[str, object]:
    try:
        body: object = await request.json()
    except ValueError as error:
        raise ApiError(400, "the body must be JSON") from error
    if not isinstance(body, dict):
        raise ApiError(400, "the body must be a JSON object")
    return {str(key): value for key, value in body.items()}
