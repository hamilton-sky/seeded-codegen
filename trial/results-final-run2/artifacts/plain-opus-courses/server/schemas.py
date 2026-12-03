"""Pydantic request bodies. JSON names are camel case."""

from __future__ import annotations

from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, StringConstraints
from pydantic.alias_generators import to_camel

from server.errors import ApiError

Text = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, strict=True)]
Email = Annotated[
    str,
    StringConstraints(strip_whitespace=True, strict=True, pattern=r"^[^@\s]+@[^@\s]+\.[^@\s]+$"),
]
Department = Literal["math", "physics", "history", "art"]
Level = Annotated[int, Field(strict=True, ge=100, le=499)]
Credits = Annotated[int, Field(strict=True, ge=1, le=6)]
Capacity = Annotated[int, Field(strict=True, ge=1)]
Year = Annotated[int, Field(strict=True, ge=1, le=4)]
Id = Annotated[str, StringConstraints(strict=True, min_length=1)]


class CamelModel(BaseModel):
    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True, extra="ignore")

    def changes(self) -> dict[str, object]:
        """The fields the body set, refusing a null for any of them."""
        out: dict[str, object] = {}
        for name in self.model_fields_set:
            value = getattr(self, name)
            if value is None:
                raise ApiError(400, f"{to_camel(name)} may not be null")
            out[name] = value
        return out


class CourseCreate(CamelModel):
    code: Text
    title: Text
    department: Department
    level: Level
    credits: Credits
    capacity: Capacity


class CourseUpdate(CamelModel):
    code: Text | None = None
    title: Text | None = None
    department: Department | None = None
    level: Level | None = None
    credits: Credits | None = None
    capacity: Capacity | None = None


class StudentCreate(CamelModel):
    full_name: Text
    email: Email
    year: Year


class StudentUpdate(CamelModel):
    full_name: Text | None = None
    email: Email | None = None
    year: Year | None = None


class EnrolmentCreate(CamelModel):
    course_id: Id
    student_id: Id
