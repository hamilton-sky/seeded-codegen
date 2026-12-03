"""Hand-written rules for Enrolment: the hooks the generated router calls and the handlers of its custom actions.

Sign-up rules: only open courses take sign-ups; a free seat makes the sign-up `enrolled`, a full course puts it on
the waiting list (the status is always chosen here, never taken from the request); 400-level courses only for third-
and fourth-year students; at most 18 credits at once (seats and waiting places); dropping or deleting a seat gives it
to whoever has waited longest.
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


class _CreateEnrolmentWithStatus(CreateEnrolment):
    """The create input plus the server-chosen status, so the insert stores it."""

    status: str


def fill_seats(conn: Connection, course_id: str, exclude_id: str | None = None) -> None:
    """Gives free seats of the course to its waiting list, longest waiting first. `exclude_id` is a row on its way out."""
    capacity = conn.execute(sa.select(courses.c.capacity).where(courses.c.id == course_id)).scalar_one_or_none()
    if capacity is None:
        return
    count_q = (
        sa.select(sa.func.count())
        .select_from(enrolments)
        .where(enrolments.c.course_id == course_id, enrolments.c.status == "enrolled")
    )
    if exclude_id is not None:
        count_q = count_q.where(enrolments.c.id != exclude_id)
    enrolled = int(conn.execute(count_q).scalar_one())
    free = int(capacity) - enrolled
    if free <= 0:
        return
    wait_q = sa.select(enrolments.c.id).where(
        enrolments.c.course_id == course_id, enrolments.c.status == "waitlisted"
    )
    if exclude_id is not None:
        wait_q = wait_q.where(enrolments.c.id != exclude_id)
    wait_q = wait_q.order_by(enrolments.c.created_at, sa.literal_column("enrolments.rowid")).limit(free)
    ids = [str(i) for i in conn.execute(wait_q).scalars()]
    if ids:
        conn.execute(sa.update(enrolments).where(enrolments.c.id.in_(ids)).values(status="enrolled"))


def before_create(input: CreateEnrolment, ctx: HookContext) -> CreateEnrolment:
    """Checks the sign-up rules and picks the status: a seat when one is free, else the waiting list."""
    conn = ctx.db
    course = conn.execute(
        sa.select(courses.c.status, courses.c.level, courses.c.credits, courses.c.capacity).where(
            courses.c.id == input.course_id
        )
    ).first()
    if course is None:
        raise HttpError(400, "courseId does not refer to an existing course")
    student = conn.execute(sa.select(students.c.year).where(students.c.id == input.student_id)).first()
    if student is None:
        raise HttpError(400, "studentId does not refer to an existing student")
    status, level, credits, capacity = str(course[0]), int(course[1]), int(course[2]), int(course[3])
    year = int(student[0])
    if status != "open":
        raise HttpError(409, f"the course is {status} and takes no sign-ups")
    active = ("enrolled", "waitlisted")
    existing = conn.execute(
        sa.select(sa.func.count())
        .select_from(enrolments)
        .where(
            enrolments.c.course_id == input.course_id,
            enrolments.c.student_id == input.student_id,
            enrolments.c.status.in_(active),
        )
    ).scalar_one()
    if int(existing) > 0:
        raise HttpError(409, "the student is already signed up for this course")
    if level >= 400 and year < 3:
        raise HttpError(409, "400-level courses are only for students in their third or fourth year")
    carried = conn.execute(
        sa.select(sa.func.coalesce(sa.func.sum(courses.c.credits), 0))
        .select_from(enrolments.join(courses, enrolments.c.course_id == courses.c.id))
        .where(enrolments.c.student_id == input.student_id, enrolments.c.status.in_(active))
    ).scalar_one()
    if int(carried) + credits > MAX_CREDITS:
        raise HttpError(
            409, f"a student may carry at most {MAX_CREDITS} credits; this would make {int(carried) + credits}"
        )
    enrolled = conn.execute(
        sa.select(sa.func.count())
        .select_from(enrolments)
        .where(enrolments.c.course_id == input.course_id, enrolments.c.status == "enrolled")
    ).scalar_one()
    new_status = "enrolled" if int(enrolled) < capacity else "waitlisted"
    return _CreateEnrolmentWithStatus.model_construct(
        course_id=input.course_id, student_id=input.student_id, status=new_status
    )


def before_delete(row: Enrolment, ctx: HookContext) -> None:
    """A deleted seat goes to whoever has waited longest."""
    if row.status == "enrolled":
        fill_seats(ctx.db, row.course_id, exclude_id=row.id)


def drop(row: Enrolment, before: Enrolment, body: object, ctx: HookContext) -> Enrolment:
    """Dropping a seat gives it to whoever has waited longest; dropping a waiting place gives nobody a seat."""
    if before.status == "enrolled":
        fill_seats(ctx.db, row.course_id, exclude_id=row.id)
    return row
