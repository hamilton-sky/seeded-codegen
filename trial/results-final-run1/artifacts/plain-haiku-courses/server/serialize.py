from __future__ import annotations

from sqlalchemy.orm import Session

from server.models import CourseRow, EnrolmentRow, StudentRow
from server.rules import count_enrolments, seats_taken, waiting_count


def course_out(session: Session, row: CourseRow) -> dict[str, object]:
    return {
        "id": row.id,
        "code": row.code,
        "title": row.title,
        "department": row.department,
        "level": row.level,
        "credits": row.credits,
        "capacity": row.capacity,
        "status": row.status,
        "enrolledCount": seats_taken(session, row.id),
        "waitlistCount": waiting_count(session, row.id),
    }


def student_out(session: Session, row: StudentRow) -> dict[str, object]:
    return {
        "id": row.id,
        "fullName": row.full_name,
        "email": row.email,
        "year": row.year,
        "enrolledCount": count_enrolments(
            session, EnrolmentRow.student_id == row.id, EnrolmentRow.status == "enrolled"
        ),
        "waitlistCount": count_enrolments(
            session, EnrolmentRow.student_id == row.id, EnrolmentRow.status == "waitlisted"
        ),
    }


def enrolment_out(row: EnrolmentRow) -> dict[str, object]:
    return {
        "id": row.id,
        "courseId": row.course_id,
        "studentId": row.student_id,
        "status": row.status,
    }
