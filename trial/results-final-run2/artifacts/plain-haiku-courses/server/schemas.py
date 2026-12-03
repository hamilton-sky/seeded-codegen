"""The request models. Pydantic checks every request body; a failure is a 400."""

from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, StrictInt, StrictStr, StringConstraints

DEPARTMENTS: tuple[str, ...] = ("math", "physics", "history", "art")
COURSE_STATUSES: tuple[str, ...] = ("open", "closed", "archived")
ENROLMENT_STATUSES: tuple[str, ...] = ("enrolled", "waitlisted", "dropped")

Text = Annotated[StrictStr, StringConstraints(strip_whitespace=True, min_length=1)]
Email = Annotated[
    StrictStr,
    StringConstraints(strip_whitespace=True, min_length=3, pattern=r"^[^@\s]+@[^@\s]+\.[^@\s]+$"),
]


class _Body(BaseModel):
    model_config = ConfigDict(extra="ignore")


class CourseIn(_Body):
    code: Text
    title: Text
    department: Literal["math", "physics", "history", "art"]
    level: Annotated[StrictInt, Field(ge=100, le=499)]
    credits: Annotated[StrictInt, Field(ge=1, le=6)]
    capacity: Annotated[StrictInt, Field(ge=1)]


class StudentIn(_Body):
    fullName: Text
    email: Email
    year: Annotated[StrictInt, Field(ge=1, le=4)]


class EnrolmentIn(_Body):
    courseId: Text
    studentId: Text
