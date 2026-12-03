"""The registrar's rules. Routers call these; they raise ApiError subclasses for refusals."""

from __future__ import annotations

import uuid
from typing import Any, TypeVar

from pydantic import BaseModel, ValidationError
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from server.errors import BadRequest, Conflict, NotFound, describe
from server.models import CourseRow, EnrolmentRow, StudentRow
from server.schemas import CourseIn, StudentIn

ACTIVE = ("enrolled", "waitlisted")
CREDIT_LIMIT = 18
SENIOR_YEAR = 3
ADVANCED_LEVEL = 400

M = TypeVar("M", bound=BaseModel)


def new_id() -> str:
    return str(uuid.uuid4())


# ---- lookups and counts -------------------------------------------------------


def load_course(session: Session, course_id: str) -> CourseRow:
    row = session.get(CourseRow, course_id)
    if row is None:
        raise NotFound("no such course")
    return row


def load_student(session: Session, student_id: str) -> StudentRow:
    row = session.get(StudentRow, student_id)
    if row is None:
        raise NotFound("no such student")
    return row


def load_enrolment(session: Session, enrolment_id: str) -> EnrolmentRow:
    row = session.scalar(select(EnrolmentRow).where(EnrolmentRow.id == enrolment_id))
    if row is None:
        raise NotFound("no such sign-up")
    return row


def count_enrolments(session: Session, *where: Any) -> int:
    total = session.scalar(select(func.count()).select_from(EnrolmentRow).where(*where))
    return int(total or 0)


def seats_taken(session: Session, course_id: str) -> int:
    return count_enrolments(
        session, EnrolmentRow.course_id == course_id, EnrolmentRow.status == "enrolled"
    )


def waiting_count(session: Session, course_id: str) -> int:
    return count_enrolments(
        session, EnrolmentRow.course_id == course_id, EnrolmentRow.status == "waitlisted"
    )


def active_for_course(session: Session, course_id: str) -> int:
    return count_enrolments(
        session, EnrolmentRow.course_id == course_id, EnrolmentRow.status.in_(ACTIVE)
    )


def active_advanced_for_student(session: Session, student_id: str) -> int:
    total = session.scalar(
        select(func.count())
        .select_from(EnrolmentRow)
        .join(CourseRow, CourseRow.id == EnrolmentRow.course_id)
        .where(
            EnrolmentRow.student_id == student_id,
            EnrolmentRow.status.in_(ACTIVE),
            CourseRow.level >= ADVANCED_LEVEL,
        )
    )
    return int(total or 0)


def student_credits(session: Session, student_id: str) -> int:
    total = session.scalar(
        select(func.coalesce(func.sum(CourseRow.credits), 0))
        .select_from(EnrolmentRow)
        .join(CourseRow, CourseRow.id == EnrolmentRow.course_id)
        .where(EnrolmentRow.student_id == student_id, EnrolmentRow.status.in_(ACTIVE))
    )
    return int(total or 0)


def merge(current: dict[str, object], patch: dict[str, object], model: type[M]) -> M:
    """Current values with the patched ones over them, checked as a whole new row."""
    fields = {key: value for key, value in patch.items() if key in model.model_fields}
    try:
        return model.model_validate({**current, **fields})
    except ValidationError as exc:
        raise BadRequest(describe(exc.errors())) from exc


# ---- seats and waiting lists ----------------------------------------------------


def promote(session: Session, course: CourseRow) -> None:
    """Hand free seats to the people who have waited longest, in sign-up order."""
    free = course.capacity - seats_taken(session, course.id)
    if free <= 0:
        return
    waiting = session.scalars(
        select(EnrolmentRow)
        .where(EnrolmentRow.course_id == course.id, EnrolmentRow.status == "waitlisted")
        .order_by(EnrolmentRow.seq)
        .limit(free)
    ).all()
    for row in waiting:
        row.status = "enrolled"
    session.flush()


# ---- courses --------------------------------------------------------------------


def course_code_taken(session: Session, code: str, ignore_id: str | None) -> bool:
    stmt = select(CourseRow.id).where(CourseRow.code == code)
    if ignore_id is not None:
        stmt = stmt.where(CourseRow.id != ignore_id)
    return session.scalar(stmt) is not None


def add_course(session: Session, data: CourseIn) -> CourseRow:
    if course_code_taken(session, data.code, None):
        raise Conflict("a course with this code already exists")
    row = CourseRow(id=new_id(), status="open", had_signups=False, **data.model_dump())
    session.add(row)
    session.flush()
    return row


def edit_course(session: Session, row: CourseRow, patch: dict[str, object]) -> None:
    current: dict[str, object] = {
        "code": row.code,
        "title": row.title,
        "department": row.department,
        "level": row.level,
        "credits": row.credits,
        "capacity": row.capacity,
    }
    data = merge(current, patch, CourseIn)
    if data.code != row.code and course_code_taken(session, data.code, row.id):
        raise Conflict("a course with this code already exists")
    if (data.level != row.level or data.credits != row.credits) and active_for_course(
        session, row.id
    ) > 0:
        raise Conflict("a course with students signed up cannot change its level or credits")
    for name, value in data.model_dump().items():
        setattr(row, name, value)
    session.flush()
    # More seats means the waiting list moves up; fewer seats never removes anyone.
    promote(session, row)


def close_course(row: CourseRow) -> None:
    if row.status != "open":
        raise Conflict("only an open course can be closed")
    row.status = "closed"


def reopen_course(row: CourseRow) -> None:
    if row.status != "closed":
        raise Conflict("only a closed course can be reopened")
    row.status = "open"


def archive_course(session: Session, row: CourseRow) -> None:
    if row.status != "closed":
        raise Conflict("only a closed course can be archived")
    if waiting_count(session, row.id) > 0:
        raise Conflict("the course still has students on its waiting list")
    row.status = "archived"


def remove_course(session: Session, row: CourseRow) -> None:
    if row.had_signups:
        raise Conflict("a course that has had sign-ups cannot be deleted")
    session.delete(row)
    session.flush()


# ---- students -------------------------------------------------------------------


def student_email_taken(session: Session, email: str, ignore_id: str | None) -> bool:
    stmt = select(StudentRow.id).where(StudentRow.email == email)
    if ignore_id is not None:
        stmt = stmt.where(StudentRow.id != ignore_id)
    return session.scalar(stmt) is not None


def add_student(session: Session, data: StudentIn) -> StudentRow:
    if student_email_taken(session, data.email, None):
        raise Conflict("a student with this email already exists")
    row = StudentRow(
        id=new_id(), full_name=data.fullName, email=data.email, year=data.year
    )
    session.add(row)
    session.flush()
    return row


def edit_student(session: Session, row: StudentRow, patch: dict[str, object]) -> None:
    current: dict[str, object] = {
        "fullName": row.full_name,
        "email": row.email,
        "year": row.year,
    }
    data = merge(current, patch, StudentIn)
    if data.email != row.email and student_email_taken(session, data.email, row.id):
        raise Conflict("a student with this email already exists")
    if data.year < SENIOR_YEAR and active_advanced_for_student(session, row.id) > 0:
        raise Conflict("400-level courses are only for students in their third or fourth year")
    row.full_name = data.fullName
    row.email = data.email
    row.year = data.year
    session.flush()


def remove_student(session: Session, row: StudentRow) -> None:
    rows = session.scalars(select(EnrolmentRow).where(EnrolmentRow.student_id == row.id)).all()
    freed = {item.course_id for item in rows if item.status == "enrolled"}
    for item in rows:
        session.delete(item)
    session.delete(row)
    session.flush()
    for course_id in freed:
        promote(session, load_course(session, course_id))


# ---- sign-ups -------------------------------------------------------------------


def sign_up(session: Session, course_id: str, student_id: str) -> EnrolmentRow:
    course = session.get(CourseRow, course_id)
    if course is None:
        raise BadRequest("courseId: no such course")
    student = session.get(StudentRow, student_id)
    if student is None:
        raise BadRequest("studentId: no such student")
    if course.status != "open":
        raise Conflict("the course is not open for sign-ups")
    already = count_enrolments(
        session,
        EnrolmentRow.course_id == course.id,
        EnrolmentRow.student_id == student.id,
        EnrolmentRow.status.in_(ACTIVE),
    )
    if already:
        raise Conflict("the student is already signed up for this course")
    if course.level >= ADVANCED_LEVEL and student.year < SENIOR_YEAR:
        raise Conflict("400-level courses are only for students in their third or fourth year")
    if student_credits(session, student.id) + course.credits > CREDIT_LIMIT:
        raise Conflict("this would take the student over 18 credits")
    status = "enrolled" if seats_taken(session, course.id) < course.capacity else "waitlisted"
    course.had_signups = True
    row = EnrolmentRow(
        id=new_id(), course_id=course.id, student_id=student.id, status=status
    )
    session.add(row)
    session.flush()
    return row


def drop(session: Session, row: EnrolmentRow) -> None:
    if row.status == "dropped":
        raise Conflict("the sign-up is already dropped")
    held_seat = row.status == "enrolled"
    row.status = "dropped"
    session.flush()
    if held_seat:
        promote(session, load_course(session, row.course_id))


def remove_enrolment(session: Session, row: EnrolmentRow) -> None:
    if row.status != "dropped":
        drop(session, row)
    session.delete(row)
    session.flush()
