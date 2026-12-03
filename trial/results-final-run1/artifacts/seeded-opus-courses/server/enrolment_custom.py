"""Hand-written rules for Enrolment: the hooks the generated router calls and the handlers of its custom actions.

A sign-up gets a seat while the course has a free one, else goes on the waiting list. A course whose capacity is 0
has no seat limit. A student carries at most 18 credits (seats and waiting list together); 400-level courses are for
third- and fourth-year students only. When a seat frees up, the longest-waiting sign-up gets it.
"""

import sqlalchemy as sa
from sqlalchemy import Connection

from server.hooks import HookContext
from server.http import HttpError
from server.models.enrolment import CreateEnrolment, Enrolment
from server.tables.course import courses
from server.tables.enrolment import enrolments
from server.tables.student import students

MAX_CREDITS = 18


class _CreateWithStatus(CreateEnrolment):
    """The create input with the server-set status the insert should store."""

    status: str = "enrolled"


def _count(conn: Connection, course_id: str, status: str, exclude: str | None = None) -> int:
    query = (
        sa.select(sa.func.count())
        .select_from(enrolments)
        .where(enrolments.c.course_id == course_id, enrolments.c.status == status)
    )
    if exclude is not None:
        query = query.where(enrolments.c.id != exclude)
    return int(conn.execute(query).scalar_one())


def fill_seats(conn: Connection, course_id: str, exclude: str | None = None) -> None:
    """Gives every free seat of the course to its waiting list, oldest sign-up first; `exclude` is not counted."""
    capacity = conn.execute(sa.select(courses.c.capacity).where(courses.c.id == course_id)).scalar_one_or_none()
    if capacity is None:
        return
    query = sa.select(enrolments.c.id).where(
        enrolments.c.course_id == course_id, enrolments.c.status == "waitlisted"
    )
    if exclude is not None:
        query = query.where(enrolments.c.id != exclude)
    query = query.order_by(enrolments.c.created_at, sa.literal_column("enrolments.rowid"))
    if int(capacity) > 0:
        free = int(capacity) - _count(conn, course_id, "enrolled", exclude)
        if free <= 0:
            return
        query = query.limit(free)
    ids = [str(r) for r in conn.execute(query).scalars().all()]
    if ids:
        conn.execute(sa.update(enrolments).where(enrolments.c.id.in_(ids)).values(status="enrolled"))


def before_create(input: CreateEnrolment, ctx: HookContext) -> CreateEnrolment:
    """Checks the sign-up rules and decides whether it gets a seat or a place on the waiting list."""
    conn = ctx.db
    course = conn.execute(
        sa.select(courses.c.status, courses.c.level, courses.c.credits, courses.c.capacity).where(
            courses.c.id == input.course_id
        )
    ).first()
    if course is None:
        raise HttpError(400, "courseId does not name a course")
    student = conn.execute(sa.select(students.c.year).where(students.c.id == input.student_id)).first()
    if student is None:
        raise HttpError(400, "studentId does not name a student")
    if course.status != "open":
        raise HttpError(409, "the course is not open for sign-ups")
    if int(course.level) >= 400 and int(student.year) < 3:
        raise HttpError(409, "400-level courses are only for students in their third or fourth year")
    carried = conn.execute(
        sa.select(sa.func.coalesce(sa.func.sum(courses.c.credits), 0))
        .select_from(enrolments.join(courses, enrolments.c.course_id == courses.c.id))
        .where(
            enrolments.c.student_id == input.student_id,
            enrolments.c.status.in_(["enrolled", "waitlisted"]),
        )
    ).scalar_one()
    if int(carried) + int(course.credits) > MAX_CREDITS:
        raise HttpError(409, f"a student may carry at most {MAX_CREDITS} credits")
    capacity = int(course.capacity)
    status = "enrolled"
    if capacity > 0:
        enrolled = _count(conn, input.course_id, "enrolled")
        waiting = _count(conn, input.course_id, "waitlisted")
        if enrolled >= capacity or waiting > 0:
            status = "waitlisted"
    return _CreateWithStatus.model_construct(
        course_id=input.course_id, student_id=input.student_id, status=status
    )


def before_delete(row: Enrolment, ctx: HookContext) -> None:
    """Deleting a sign-up with a seat gives that seat to the longest-waiting sign-up."""
    if row.status == "enrolled":
        fill_seats(ctx.db, row.course_id, exclude=row.id)


def drop(row: Enrolment, before: Enrolment, body: object, ctx: HookContext) -> Enrolment:
    """A dropped seat goes to the longest-waiting sign-up; a dropped waiting place gives nobody a seat."""
    if before.status == "enrolled":
        fill_seats(ctx.db, row.course_id)
    return row
