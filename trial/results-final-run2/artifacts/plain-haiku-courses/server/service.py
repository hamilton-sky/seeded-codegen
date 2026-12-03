"""The registry's rules. The routers call these; a refused change raises ApiError (409, or 400 for bad references)."""

import uuid
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.orm import InstrumentedAttribute, Session
from sqlalchemy.sql.elements import ColumnElement

from server.common import ApiError
from server.schemas import CourseIn, EnrolmentIn, StudentIn
from server.tables import CourseRow, EnrolmentRow, StudentRow

MAX_CREDITS = 18
SENIOR_LEVEL = 400
SENIOR_MIN_YEAR = 3
ACTIVE_STATUSES: tuple[str, ...] = ("enrolled", "waitlisted")


# ---------------------------------------------------------------- lookups


def new_id() -> str:
    return str(uuid.uuid4())


def find_course(db: Session, course_id: str) -> CourseRow | None:
    return db.scalar(select(CourseRow).where(CourseRow.id == course_id))


def find_student(db: Session, student_id: str) -> StudentRow | None:
    return db.scalar(select(StudentRow).where(StudentRow.id == student_id))


def find_enrolment(db: Session, enrolment_id: str) -> EnrolmentRow | None:
    return db.scalar(select(EnrolmentRow).where(EnrolmentRow.id == enrolment_id))


def require_course(db: Session, course_id: str) -> CourseRow:
    row = find_course(db, course_id)
    if row is None:
        raise ApiError(404, f"no course with id {course_id}")
    return row


def require_student(db: Session, student_id: str) -> StudentRow:
    row = find_student(db, student_id)
    if row is None:
        raise ApiError(404, f"no student with id {student_id}")
    return row


def require_enrolment(db: Session, enrolment_id: str) -> EnrolmentRow:
    row = find_enrolment(db, enrolment_id)
    if row is None:
        raise ApiError(404, f"no sign-up with id {enrolment_id}")
    return row


def _course_with_code(db: Session, code: str) -> CourseRow | None:
    return db.scalar(select(CourseRow).where(CourseRow.code == code))


def _student_with_email(db: Session, email: str) -> StudentRow | None:
    return db.scalar(select(StudentRow).where(StudentRow.email == email))


def _active_signup(db: Session, course_id: str, student_id: str) -> EnrolmentRow | None:
    return db.scalar(
        select(EnrolmentRow).where(
            EnrolmentRow.course_id == course_id,
            EnrolmentRow.student_id == student_id,
            EnrolmentRow.status.in_(ACTIVE_STATUSES),
        )
    )


# ---------------------------------------------------------------- counts


def _tally(db: Session, owner: InstrumentedAttribute[str], owner_id: str) -> tuple[int, int]:
    """(seats held, waiting) for one course or one student."""
    rows = db.execute(
        select(EnrolmentRow.status, func.count())
        .where(owner == owner_id)
        .group_by(EnrolmentRow.status)
    ).all()
    counts = {status: int(total) for status, total in rows}
    return counts.get("enrolled", 0), counts.get("waitlisted", 0)


def course_counts(db: Session, course_id: str) -> tuple[int, int]:
    return _tally(db, EnrolmentRow.course_id, course_id)


def student_counts(db: Session, student_id: str) -> tuple[int, int]:
    return _tally(db, EnrolmentRow.student_id, student_id)


def credits_in_use(db: Session, student_id: str) -> int:
    """Credits of the courses the student has a seat in or is waiting for."""
    total = db.scalar(
        select(func.coalesce(func.sum(CourseRow.credits), 0))
        .select_from(EnrolmentRow)
        .join(CourseRow, CourseRow.id == EnrolmentRow.course_id)
        .where(EnrolmentRow.student_id == student_id, EnrolmentRow.status.in_(ACTIVE_STATUSES))
    )
    return int(total or 0)


# ---------------------------------------------------------------- JSON views


def course_json(db: Session, row: CourseRow) -> dict[str, Any]:
    enrolled, waiting = course_counts(db, row.id)
    return {
        "id": row.id,
        "code": row.code,
        "title": row.title,
        "department": row.department,
        "level": row.level,
        "credits": row.credits,
        "capacity": row.capacity,
        "status": row.status,
        "enrolledCount": enrolled,
        "waitlistCount": waiting,
    }


def course_fields(row: CourseRow) -> dict[str, Any]:
    return {
        "code": row.code,
        "title": row.title,
        "department": row.department,
        "level": row.level,
        "credits": row.credits,
        "capacity": row.capacity,
    }


def student_json(db: Session, row: StudentRow) -> dict[str, Any]:
    enrolled, waiting = student_counts(db, row.id)
    return {
        "id": row.id,
        "fullName": row.full_name,
        "email": row.email,
        "year": row.year,
        "enrolledCount": enrolled,
        "waitlistCount": waiting,
    }


def enrolment_json(row: EnrolmentRow) -> dict[str, Any]:
    return {"id": row.id, "courseId": row.course_id, "studentId": row.student_id, "status": row.status}


# ---------------------------------------------------------------- courses


def create_course(db: Session, data: CourseIn) -> CourseRow:
    if _course_with_code(db, data.code) is not None:
        raise ApiError(409, "that course code is already taken")
    row = CourseRow(
        id=new_id(),
        code=data.code,
        title=data.title,
        department=data.department,
        level=data.level,
        credits=data.credits,
        capacity=data.capacity,
        status="open",
    )
    db.add(row)
    db.flush()
    return row


def update_course(db: Session, row: CourseRow, data: CourseIn) -> CourseRow:
    clash = _course_with_code(db, data.code)
    if clash is not None and clash.id != row.id:
        raise ApiError(409, "that course code is already taken")
    row.code = data.code
    row.title = data.title
    row.department = data.department
    row.level = data.level
    row.credits = data.credits
    row.capacity = data.capacity
    db.flush()
    # A larger capacity seats people from the waiting list, oldest sign-up first.
    promote_waitlist(db, row)
    return row


def close_course(db: Session, row: CourseRow) -> CourseRow:
    if row.status != "open":
        raise ApiError(409, "only an open course can be closed")
    row.status = "closed"
    db.flush()
    return row


def reopen_course(db: Session, row: CourseRow) -> CourseRow:
    if row.status != "closed":
        raise ApiError(409, "only a closed course can be reopened")
    row.status = "open"
    db.flush()
    return row


def archive_course(db: Session, row: CourseRow) -> CourseRow:
    if row.status != "closed":
        raise ApiError(409, "only a closed course can be archived")
    _enrolled, waiting = course_counts(db, row.id)
    if waiting > 0:
        raise ApiError(409, "the course still has students on its waiting list")
    row.status = "archived"
    db.flush()
    return row


def delete_course(db: Session, row: CourseRow) -> None:
    count = db.scalar(select(func.count()).select_from(EnrolmentRow).where(EnrolmentRow.course_id == row.id)) or 0
    if count > 0:
        raise ApiError(409, "a course that has had sign-ups cannot be deleted")
    db.delete(row)
    db.flush()


# ---------------------------------------------------------------- students


def create_student(db: Session, data: StudentIn) -> StudentRow:
    if _student_with_email(db, data.email) is not None:
        raise ApiError(409, "that email is already registered")
    row = StudentRow(id=new_id(), full_name=data.fullName, email=data.email, year=data.year)
    db.add(row)
    db.flush()
    return row


def update_student(db: Session, row: StudentRow, data: StudentIn) -> StudentRow:
    clash = _student_with_email(db, data.email)
    if clash is not None and clash.id != row.id:
        raise ApiError(409, "that email is already registered")
    row.full_name = data.fullName
    row.email = data.email
    row.year = data.year
    db.flush()
    return row


def delete_student(db: Session, row: StudentRow) -> None:
    """Removes the student's sign-ups too; a seat they held goes to the next person waiting."""
    signups = db.scalars(select(EnrolmentRow).where(EnrolmentRow.student_id == row.id)).all()
    freed = [signup.course_id for signup in signups if signup.status == "enrolled"]
    for signup in signups:
        db.delete(signup)
    db.flush()
    db.delete(row)
    db.flush()
    for course_id in dict.fromkeys(freed):
        _promote_for(db, course_id)


# ---------------------------------------------------------------- sign-ups


def sign_up(db: Session, data: EnrolmentIn) -> EnrolmentRow:
    course = find_course(db, data.courseId)
    if course is None:
        raise ApiError(400, "courseId: no such course")
    student = find_student(db, data.studentId)
    if student is None:
        raise ApiError(400, "studentId: no such student")
    if course.status != "open":
        raise ApiError(409, "the course is not open for sign-ups")
    if _active_signup(db, course.id, student.id) is not None:
        raise ApiError(409, "the student already has an active sign-up for this course")
    if course.level >= SENIOR_LEVEL and student.year < SENIOR_MIN_YEAR:
        raise ApiError(409, "400-level courses are only open to third and fourth year students")
    if credits_in_use(db, student.id) + course.credits > MAX_CREDITS:
        raise ApiError(409, f"a student may carry at most {MAX_CREDITS} credits at once")
    enrolled, _waiting = course_counts(db, course.id)
    status = "enrolled" if enrolled < course.capacity else "waitlisted"
    row = EnrolmentRow(id=new_id(), course_id=course.id, student_id=student.id, status=status)
    db.add(row)
    db.flush()
    return row


def drop_enrolment(db: Session, row: EnrolmentRow) -> EnrolmentRow:
    if row.status == "dropped":
        raise ApiError(409, "that sign-up has already been dropped")
    held_seat = row.status == "enrolled"
    row.status = "dropped"
    db.flush()
    if held_seat:
        _promote_for(db, row.course_id)
    return row


def delete_enrolment(db: Session, row: EnrolmentRow) -> None:
    held_seat = row.status == "enrolled"
    course_id = row.course_id
    db.delete(row)
    db.flush()
    if held_seat:
        _promote_for(db, course_id)


def promote_waitlist(db: Session, course: CourseRow) -> None:
    """Gives every free seat of the course to the people waiting, oldest sign-up first."""
    enrolled, _waiting = course_counts(db, course.id)
    free = course.capacity - enrolled
    if free <= 0:
        return
    waiting = db.scalars(
        select(EnrolmentRow)
        .where(EnrolmentRow.course_id == course.id, EnrolmentRow.status == "waitlisted")
        .order_by(EnrolmentRow.seq)
        .limit(free)
    ).all()
    for signup in waiting:
        signup.status = "enrolled"
    db.flush()


def _promote_for(db: Session, course_id: str) -> None:
    course = find_course(db, course_id)
    if course is not None:
        promote_waitlist(db, course)


# ---------------------------------------------------------------- lists


def list_students(db: Session, year: int | None) -> list[StudentRow]:
    stmt = select(StudentRow)
    if year is not None:
        stmt = stmt.where(StudentRow.year == year)
    return list(db.scalars(stmt.order_by(StudentRow.seq)).all())


def list_enrolments(
    db: Session,
    *,
    status: str | None = None,
    course_id: str | None = None,
    student_id: str | None = None,
) -> list[EnrolmentRow]:
    conditions: list[ColumnElement[bool]] = []
    if status is not None:
        conditions.append(EnrolmentRow.status == status)
    if course_id is not None:
        conditions.append(EnrolmentRow.course_id == course_id)
    if student_id is not None:
        conditions.append(EnrolmentRow.student_id == student_id)
    stmt = select(EnrolmentRow)
    for condition in conditions:
        stmt = stmt.where(condition)
    return list(db.scalars(stmt.order_by(EnrolmentRow.seq)).all())
