from __future__ import annotations

from typing import Any

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse, RedirectResponse
from sqlalchemy import Engine
from sqlalchemy.orm import sessionmaker
from starlette.exceptions import HTTPException as StarletteHTTPException

from server import courses, enrolments, students
from server.db import ROOT
from server.errors import ApiError, describe
from server.web import mount_ui


def create_app(engine: Engine) -> FastAPI:
    """The app over a database that is already migrated."""
    app = FastAPI(title="Course registrar")
    app.state.sessions = sessionmaker(engine, expire_on_commit=False)

    app.include_router(courses.router)
    app.include_router(students.router)
    app.include_router(enrolments.router)

    @app.exception_handler(ApiError)
    async def api_error(_: Request, exc: ApiError) -> JSONResponse:
        return JSONResponse({"error": exc.message}, status_code=exc.status_code)

    @app.exception_handler(StarletteHTTPException)
    async def http_error(_: Request, exc: StarletteHTTPException) -> JSONResponse:
        return JSONResponse({"error": str(exc.detail)}, status_code=exc.status_code)

    @app.exception_handler(RequestValidationError)
    async def invalid_request(_: Request, exc: RequestValidationError) -> JSONResponse:
        errors: list[Any] = exc.errors()
        return JSONResponse({"error": describe(errors)}, status_code=400)

    @app.get("/", include_in_schema=False)
    def root() -> RedirectResponse:
        return RedirectResponse("/ui/")

    mount_ui(app, ROOT / "dist" / "web")
    return app
