"""The /students routes."""

from fastapi import APIRouter, Request
from fastapi.responses import JSONResponse, Response

from server import service
from server.common import editable, int_param, open_session, read_object, validate
from server.schemas import StudentIn
from server.tables import StudentRow

router = APIRouter()


@router.get("/students")
def list_students(request: Request) -> JSONResponse:
    year = int_param(request.query_params, "year")
    with open_session(request) as db:
        rows = service.list_students(db, year)
        return JSONResponse([service.student_json(db, row) for row in rows])


@router.post("/students")
async def create_student(request: Request) -> JSONResponse:
    data = validate(StudentIn, await read_object(request))
    with open_session(request) as db:
        row = service.create_student(db, data)
        db.commit()
        return JSONResponse(service.student_json(db, row), status_code=201)


@router.get("/students/{student_id}")
def get_student(student_id: str, request: Request) -> JSONResponse:
    with open_session(request) as db:
        row = service.require_student(db, student_id)
        return JSONResponse(service.student_json(db, row))


@router.patch("/students/{student_id}")
async def update_student(student_id: str, request: Request) -> JSONResponse:
    body = await read_object(request)
    with open_session(request) as db:
        row = service.require_student(db, student_id)
        current = {"fullName": row.full_name, "email": row.email, "year": row.year}
        data = validate(StudentIn, {**current, **editable(body, StudentIn)})
        service.update_student(db, row, data)
        db.commit()
        return JSONResponse(service.student_json(db, row))


@router.delete("/students/{student_id}")
def delete_student(student_id: str, request: Request) -> Response:
    with open_session(request) as db:
        row: StudentRow = service.require_student(db, student_id)
        service.delete_student(db, row)
        db.commit()
    return Response(status_code=204)


@router.get("/students/{student_id}/enrolments")
def student_enrolments(student_id: str, request: Request) -> JSONResponse:
    with open_session(request) as db:
        service.require_student(db, student_id)
        rows = service.list_enrolments(db, student_id=student_id)
        return JSONResponse([service.enrolment_json(row) for row in rows])
