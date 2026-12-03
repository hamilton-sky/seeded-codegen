"""The /enrolments routes: sign-ups to courses, with their seat or waiting-list status."""

from collections.abc import Callable

from fastapi import APIRouter, Request
from fastapi.responses import JSONResponse, Response
from sqlalchemy.orm import Session

from server import service
from server.common import choice_param, open_session, read_object, text_param, validate
from server.schemas import ENROLMENT_STATUSES, EnrolmentIn
from server.tables import EnrolmentRow

router = APIRouter()


@router.get("/enrolments")
def list_enrolments(request: Request) -> JSONResponse:
    params = request.query_params
    status = choice_param(params, "status", ENROLMENT_STATUSES)
    course_id = text_param(params, "courseId")
    student_id = text_param(params, "studentId")
    with open_session(request) as db:
        rows = service.list_enrolments(db, status=status, course_id=course_id, student_id=student_id)
        return JSONResponse([service.enrolment_json(row) for row in rows])


@router.post("/enrolments")
async def create_enrolment(request: Request) -> JSONResponse:
    data = validate(EnrolmentIn, await read_object(request))
    with open_session(request) as db:
        row = service.sign_up(db, data)
        db.commit()
        return JSONResponse(service.enrolment_json(row), status_code=201)


@router.get("/enrolments/{enrolment_id}")
def get_enrolment(enrolment_id: str, request: Request) -> JSONResponse:
    with open_session(request) as db:
        return JSONResponse(service.enrolment_json(service.require_enrolment(db, enrolment_id)))


@router.delete("/enrolments/{enrolment_id}")
def delete_enrolment(enrolment_id: str, request: Request) -> Response:
    with open_session(request) as db:
        service.delete_enrolment(db, service.require_enrolment(db, enrolment_id))
        db.commit()
    return Response(status_code=204)


def _move(
    request: Request,
    enrolment_id: str,
    action: Callable[[Session, EnrolmentRow], EnrolmentRow],
) -> JSONResponse:
    with open_session(request) as db:
        row = action(db, service.require_enrolment(db, enrolment_id))
        db.commit()
        return JSONResponse(service.enrolment_json(row))


@router.post("/enrolments/{enrolment_id}/drop")
def drop_enrolment(enrolment_id: str, request: Request) -> JSONResponse:
    return _move(request, enrolment_id, service.drop_enrolment)
