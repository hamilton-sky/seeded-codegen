"""Pydantic models for request bodies, and the JSON shapes of the rows."""

from __future__ import annotations

import re
from typing import Annotated, Any, Literal

from pydantic import BaseModel, ConfigDict, Field, StrictInt, StrictStr, field_validator
from pydantic.alias_generators import to_camel

from server.models import Course, Enrolment, Student

Department = Literal["math", "physics", "history", "art"]
DEPARTMENTS: tuple[str, ...] = ("math", "physics", "history", "art")
COURSE_STATUSES: tuple[str, ...] = ("open", "closed", "archived")
ENROLMENT_STATUSES: tuple[str, ...] = ("enrolled", "waitlisted", "dropped")

EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")

Level = Annotated[StrictInt, Field(ge=100, le=499)]
Credits = Annotated[StrictInt, Field(ge=1, le=6)]
Capacity = Annotated[StrictInt, Field(ge=0, le=100000)]
Year = Annotated[StrictInt, Field(ge=1, le=4)]


class Body(BaseModel):
    model_config = ConfigDict(
        alias_generator=to_camel, populate_by_name=True, extra="ignore"
    )


def _text(value: Any) -> Any:
    if isinstance(value, str):
        value = value.strip()
        if not value:
            raise ValueError("must not be empty")
    return value


def _email(value: Any) -> Any:
    if isinstance(value, str):
        value = value.strip()
        if not EMAIL_RE.match(value):
            raise ValueError("must be an email address")
    return value


class CourseCreate(Body):
    code: StrictStr
    title: StrictStr
    department: Department
    level: Level
    credits: Credits
    capacity: Capacity

    _v_text = field_validator("code", "title")(_text)


class CoursePatch(Body):
    code: StrictStr | None = None
    title: StrictStr | None = None
    department: Department | None = None
    level: Level | None = None
    credits: Credits | None = None
    capacity: Capacity | None = None

    _v_text = field_validator("code", "title")(_text)


class StudentCreate(Body):
    full_name: StrictStr
    email: StrictStr
    year: Year

    _v_text = field_validator("full_name")(_text)
    _v_email = field_validator("email")(_email)


class StudentPatch(Body):
    full_name: StrictStr | None = None
    email: StrictStr | None = None
    year: Year | None = None

    _v_text = field_validator("full_name")(_text)
    _v_email = field_validator("email")(_email)


class EnrolmentCreate(Body):
    course_id: StrictStr
    student_id: StrictStr


def course_out(c: Course, enrolled: int, waiting: int) -> dict[str, Any]:
    return {
        "id": c.id,
        "code": c.code,
        "title": c.title,
        "department": c.department,
        "level": c.level,
        "credits": c.credits,
        "capacity": c.capacity,
        "status": c.status,
        "enrolledCount": enrolled,
        "waitlistCount": waiting,
    }


def student_out(s: Student, enrolled: int, waiting: int) -> dict[str, Any]:
    return {
        "id": s.id,
        "fullName": s.full_name,
        "email": s.email,
        "year": s.year,
        "enrolledCount": enrolled,
        "waitlistCount": waiting,
    }


def enrolment_out(e: Enrolment) -> dict[str, Any]:
    return {
        "id": e.id,
        "courseId": e.course_id,
        "studentId": e.student_id,
        "status": e.status,
    }
