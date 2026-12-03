from __future__ import annotations

from typing import Annotated, Literal, get_args

from pydantic import BaseModel, Field, StrictInt, StringConstraints

Text = Annotated[str, StringConstraints(strict=True, strip_whitespace=True, min_length=1)]
Email = Annotated[
    str,
    StringConstraints(
        strict=True,
        strip_whitespace=True,
        min_length=3,
        pattern=r"^[^@\s]+@[^@\s]+\.[^@\s]+$",
    ),
]
Department = Literal["math", "physics", "history", "art"]
DEPARTMENTS: tuple[str, ...] = get_args(Department)
COURSE_STATUSES: tuple[str, ...] = ("open", "closed", "archived")
ENROLMENT_STATUSES: tuple[str, ...] = ("enrolled", "waitlisted", "dropped")


class CourseIn(BaseModel):
    code: Text
    title: Text
    department: Department
    level: Annotated[StrictInt, Field(ge=100, le=499)]
    credits: Annotated[StrictInt, Field(ge=1, le=6)]
    capacity: Annotated[StrictInt, Field(ge=0)]


class StudentIn(BaseModel):
    fullName: Text
    email: Email
    year: Annotated[StrictInt, Field(ge=1, le=4)]


class EnrolmentIn(BaseModel):
    courseId: Text
    studentId: Text
