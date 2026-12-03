"""The /courses routes."""

from collections.abc import Callable

from fastapi import APIRouter, Request
from fastapi.responses import JSONResponse, Response
from sqlalchemy import func, select
from sqlalchemy.orm import Session
from sqlalchemy.sql.elements import ColumnElement

from server import service
from server.common import choice_param, editable, int_param, open_session, read_object, validate
from server.schemas import COURSE_STATUSES, DEPARTMENTS, CourseIn
from server.tables import CourseRow

router = APIRouter()


@router.get("/courses")
def list_courses(request: Request) -> JSONResponse:
    params = request.query_params
    conditions: list[ColumnElement[bool]] = []
    department = choice_param(params, "department", DEPARTMENTS)
    if department is not None:
        conditions.append(CourseRow.department == department)
    status = choice_param(params, "status", COURSE_STATUSES)
    if status is not None:
        conditions.append(CourseRow.status == status)
    level = int_param(params, "level")
    if level is not None:
        conditions.append(CourseRow.level == level)
    limit = int_param(params, "limit", minimum=1) or 10
    offset = int_param(params, "offset", minimum=0) or 0

    rows_stmt = select(CourseRow)
    total_stmt = select(func.count()).select_from(CourseRow)
    for condition in conditions:
        rows_stmt = rows_stmt.where(condition)
        total_stmt = total_stmt.where(condition)
    with open_session(request) as db:
        total = db.scalar(total_stmt) or 0
        rows = db.scalars(rows_stmt.order_by(CourseRow.code).offset(offset).limit(limit)).all()
        items = [service.course_json(db, row) for row in rows]
    return JSONResponse({"items": items, "total": total})


@router.post("/courses")
async def create_course(request: Request) -> JSONResponse:
    data = validate(CourseIn, await read_object(request))
    with open_session(request) as db:
        row = service.create_course(db, data)
        db.commit()
        return JSONResponse(service.course_json(db, row), status_code=201)


@router.get("/courses/{course_id}")
def get_course(course_id: str, request: Request) -> JSONResponse:
    with open_session(request) as db:
        row = service.require_course(db, course_id)
        return JSONResponse(service.course_json(db, row))


@router.patch("/courses/{course_id}")
async def update_course(course_id: str, request: Request) -> JSONResponse:
    body = await read_object(request)
    with open_session(request) as db:
        row = service.require_course(db, course_id)
        data = validate(CourseIn, {**service.course_fields(row), **editable(body, CourseIn)})
        service.update_course(db, row, data)
        db.commit()
        return JSONResponse(service.course_json(db, row))


@router.delete("/courses/{course_id}")
def delete_course(course_id: str, request: Request) -> Response:
    with open_session(request) as db:
        service.delete_course(db, service.require_course(db, course_id))
        db.commit()
    return Response(status_code=204)


def _move(
    request: Request,
    course_id: str,
    action: Callable[[Session, CourseRow], CourseRow],
) -> JSONResponse:
    with open_session(request) as db:
        row = action(db, service.require_course(db, course_id))
        db.commit()
        return JSONResponse(service.course_json(db, row))


@router.post("/courses/{course_id}/close")
def close_course(course_id: str, request: Request) -> JSONResponse:
    return _move(request, course_id, service.close_course)


@router.post("/courses/{course_id}/reopen")
def reopen_course(course_id: str, request: Request) -> JSONResponse:
    return _move(request, course_id, service.reopen_course)


@router.post("/courses/{course_id}/archive")
def archive_course(course_id: str, request: Request) -> JSONResponse:
    return _move(request, course_id, service.archive_course)


@router.get("/courses/{course_id}/enrolments")
def course_enrolments(course_id: str, request: Request) -> JSONResponse:
    with open_session(request) as db:
        service.require_course(db, course_id)
        rows = service.list_enrolments(db, course_id=course_id)
        return JSONResponse([service.enrolment_json(row) for row in rows])
