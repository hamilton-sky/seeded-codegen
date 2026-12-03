"""The FastAPI app."""

from __future__ import annotations

from fastapi import FastAPI
from fastapi.responses import RedirectResponse
from sqlalchemy import Engine

from server import courses, enrolments, errors, static, students
from server.database import Database, make_engine, migrate


def create_app(engine: Engine | None = None) -> FastAPI:
    if engine is None:
        engine = make_engine()
        migrate(engine)
    app = FastAPI(title="Course registrar", docs_url=None, redoc_url=None)
    app.state.db = Database(engine)
    errors.install(app)

    @app.get("/", include_in_schema=False)
    def root() -> RedirectResponse:
        return RedirectResponse("/ui/")

    app.include_router(courses.router, prefix="/courses")
    app.include_router(students.router, prefix="/students")
    app.include_router(enrolments.router, prefix="/enrolments")
    app.include_router(static.router)
    return app
