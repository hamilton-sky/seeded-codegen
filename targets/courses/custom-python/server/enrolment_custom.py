"""Hand-written rules for Enrolment: seats, the waiting list and a student's load, which the spec cannot express.

The spec holds the rest: enrolments only on an open course, the status only the server sets and dropping. A course
holds as many enrolled students as its capacity; anyone after that waits, first come first served, and a dropped seat
goes to the first in line. A student takes at most 18 credits (enrolled and waiting), and 400-level courses are for
third- and fourth-year students.
"""

import sqlalchemy as sa

from server.hooks import HookContext
from server.http import HttpError
from server.models.enrolment import CreateEnrolment, Enrolment
from server.tables.course import courses
from server.tables.enrolment import enrolments
from server.tables.student import students

MAX_CREDITS = 18
LIVE = ("enrolled", "waitlisted")


def _enrolled(course_id: str, ctx: HookContext) -> int:
    query = sa.select(sa.func.count()).where(enrolments.c.course_id == course_id, enrolments.c.status == "enrolled")
    return int(ctx.db.execute(query).scalar_one())


def promote(course_id: str, ctx: HookContext) -> None:
    """Moves the first waiting students of the course into its free seats, oldest first."""
    capacity = ctx.db.execute(sa.select(courses.c.capacity).where(courses.c.id == course_id)).scalar_one()
    free = int(capacity) - _enrolled(course_id, ctx)
    if free <= 0:
        return
    waiting = (
        sa.select(enrolments.c.id)
        .where(enrolments.c.course_id == course_id, enrolments.c.status == "waitlisted")
        .order_by(enrolments.c.created_at.asc(), enrolments.c.id.asc())
        .limit(free)
    )
    ids = [r.id for r in ctx.db.execute(waiting).all()]
    if ids:
        ctx.db.execute(sa.update(enrolments).where(enrolments.c.id.in_(ids)).values(status="enrolled"))


def before_create(input: CreateEnrolment, ctx: HookContext) -> CreateEnrolment:
    """
    Refuses (409) a 400-level course for a first- or second-year student, and an enrolment that would take the
    student past 18 credits. Unknown course or student ids are left to the router, which answers 400.
    """
    course = ctx.db.execute(sa.select(courses.c.level, courses.c.credits).where(courses.c.id == input.course_id)).first()
    student = ctx.db.execute(sa.select(students.c.year).where(students.c.id == input.student_id)).first()
    if course is None or student is None:
        return input
    if course.level >= 400 and student.year < 3:
        raise HttpError(409, "400-level courses are for third- and fourth-year students")
    taken = ctx.db.execute(
        sa.select(sa.func.coalesce(sa.func.sum(courses.c.credits), 0))
        .select_from(enrolments.join(courses, courses.c.id == enrolments.c.course_id))
        .where(enrolments.c.student_id == input.student_id, enrolments.c.status.in_(LIVE))
    ).scalar_one()
    if int(taken) + int(course.credits) > MAX_CREDITS:
        raise HttpError(409, f"the student already takes {taken} credits; {course.credits} more would pass {MAX_CREDITS}")
    return input


def after_create(row: Enrolment, ctx: HookContext) -> None:
    """A course already full puts the new enrolment on its waiting list."""
    capacity = ctx.db.execute(sa.select(courses.c.capacity).where(courses.c.id == row.course_id)).scalar_one()
    if _enrolled(row.course_id, ctx) > int(capacity):
        ctx.db.execute(sa.update(enrolments).where(enrolments.c.id == row.id).values(status="waitlisted"))


def drop(row: Enrolment, before: Enrolment, body: object, ctx: HookContext) -> Enrolment:
    """drop: a freed seat goes to the first student on the waiting list."""
    _ = body
    if before.status == "enrolled":
        promote(row.course_id, ctx)
    return row
