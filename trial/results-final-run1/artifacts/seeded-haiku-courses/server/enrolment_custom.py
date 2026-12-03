'''Hand-written rules for Enrolment: the hooks the generated router calls and the handlers of its custom actions.

seeded-codegen wrote this stub once and never touches this file again; it is yours to edit. A raised
HttpError(status, message) answers that status with {'error': message}; any other error answers 500. Either way
every write of the request is undone.
'''

import sqlalchemy as sa
from sqlalchemy import Connection

from server.hooks import HookContext
from server.http import HttpError
from server.models.enrolment import CreateEnrolment, Enrolment
from server.tables.course import courses
from server.tables.enrolment import enrolments
from server.tables.student import students

ACTIVE = ('enrolled', 'waitlisted')
CREDIT_LIMIT = 18


class _PlacedEnrolment(CreateEnrolment):
    '''The insert before_create returns: the sign-up's status, which the server works out from the seats.'''

    status: str = 'enrolled'


def promote_waitlist(conn: Connection, course_id: str) -> None:
    '''Gives the free seats of a course to its waiting list, longest waiting (earliest created) first.'''
    capacity = conn.execute(sa.select(courses.c.capacity).where(courses.c.id == course_id)).scalar_one_or_none()
    if capacity is None:
        return
    enrolled = conn.execute(
        sa.select(sa.func.count())
        .select_from(enrolments)
        .where(enrolments.c.course_id == course_id, enrolments.c.status == 'enrolled')
    ).scalar_one()
    free = int(capacity) - int(enrolled)
    if free <= 0:
        return
    next_ids = list(
        conn.execute(
            sa.select(enrolments.c.id)
            .where(enrolments.c.course_id == course_id, enrolments.c.status == 'waitlisted')
            .order_by(enrolments.c.created_at, enrolments.c.id)
            .limit(free)
        ).scalars()
    )
    if next_ids:
        conn.execute(sa.update(enrolments).where(enrolments.c.id.in_(next_ids)).values(status='enrolled'))


def before_create(input: CreateEnrolment, ctx: HookContext) -> CreateEnrolment:
    '''Refuses a sign-up the rules forbid; otherwise places it in a seat, or on the waiting list when the course is full.'''
    conn = ctx.db
    course = conn.execute(sa.select(courses).where(courses.c.id == input.course_id)).mappings().first()
    if course is None:
        raise HttpError(400, 'unknown course')
    student = conn.execute(sa.select(students).where(students.c.id == input.student_id)).mappings().first()
    if student is None:
        raise HttpError(400, 'unknown student')
    if str(course['status']) != 'open':
        raise HttpError(409, 'the course is not open for sign-ups')
    duplicate = conn.execute(
        sa.select(enrolments.c.id)
        .where(
            enrolments.c.course_id == input.course_id,
            enrolments.c.student_id == input.student_id,
            enrolments.c.status.in_(ACTIVE),
        )
        .limit(1)
    ).first()
    if duplicate is not None:
        raise HttpError(409, 'the student already has a sign-up for this course')
    if int(course['level']) >= 400 and int(student['year']) < 3:
        raise HttpError(409, '400-level courses are only for students in their third or fourth year')
    carried = conn.execute(
        sa.select(sa.func.coalesce(sa.func.sum(courses.c.credits), 0))
        .select_from(enrolments.join(courses, enrolments.c.course_id == courses.c.id))
        .where(enrolments.c.student_id == input.student_id, enrolments.c.status.in_(ACTIVE))
    ).scalar_one()
    if int(carried) + int(course['credits']) > CREDIT_LIMIT:
        raise HttpError(409, 'a student may carry at most 18 credits at once')
    enrolled = conn.execute(
        sa.select(sa.func.count())
        .select_from(enrolments)
        .where(enrolments.c.course_id == input.course_id, enrolments.c.status == 'enrolled')
    ).scalar_one()
    status = 'enrolled' if int(enrolled) < int(course['capacity']) else 'waitlisted'
    return _PlacedEnrolment.model_construct(
        course_id=input.course_id,
        student_id=input.student_id,
        status=status,
    )


def before_delete(row: Enrolment, ctx: HookContext) -> None:
    '''Deleting an active sign-up drops it first, so its seat goes to the next waiting student.'''
    if row.status in ACTIVE:
        ctx.db.execute(sa.update(enrolments).where(enrolments.c.id == row.id).values(status='dropped'))
        promote_waitlist(ctx.db, row.course_id)


def drop(row: Enrolment, before: Enrolment, body: object, ctx: HookContext) -> Enrolment:
    '''Frees the seat of an enrolled sign-up (or leaves the waiting list) and gives the seat to the next waiting student.'''
    promote_waitlist(ctx.db, row.course_id)
    return row
