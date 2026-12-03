"""The FastAPI app: API routers, JSON errors and the built UI under /ui/."""

from __future__ import annotations

from pathlib import Path

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import FileResponse, JSONResponse, RedirectResponse, Response
from sqlalchemy import Engine
from sqlalchemy.orm import sessionmaker
from starlette.exceptions import HTTPException as StarletteHTTPException

from server import courses, enrolments, students
from server.db import ROOT
from server.errors import ApiError

DIST = ROOT / "dist" / "web"


def _validation_message(exc: RequestValidationError) -> str:
    errors = exc.errors()
    if not errors:
        return "invalid request"
    first = errors[0]
    loc = [str(p) for p in first.get("loc", ()) if p not in ("body", "query", "path")]
    where = ".".join(loc)
    msg = str(first.get("msg", "invalid value"))
    if first.get("type") == "missing":
        return f"{where} is required" if where else "request body is required"
    return f"{where}: {msg}" if where else msg


def create_app(engine: Engine, dist: Path = DIST) -> FastAPI:
    app = FastAPI(title="Course registrar")
    app.state.sessionmaker = sessionmaker(bind=engine, expire_on_commit=False)

    @app.exception_handler(ApiError)
    async def api_error(_request: Request, exc: ApiError) -> JSONResponse:
        return JSONResponse({"error": exc.message}, status_code=exc.status)

    @app.exception_handler(RequestValidationError)
    async def invalid(_request: Request, exc: RequestValidationError) -> JSONResponse:
        return JSONResponse({"error": _validation_message(exc)}, status_code=400)

    @app.exception_handler(StarletteHTTPException)
    async def http_error(_request: Request, exc: StarletteHTTPException) -> JSONResponse:
        message = exc.detail if isinstance(exc.detail, str) else "request failed"
        return JSONResponse({"error": message}, status_code=exc.status_code)

    app.include_router(courses.router, prefix="/courses")
    app.include_router(students.router, prefix="/students")
    app.include_router(enrolments.router, prefix="/enrolments")

    @app.get("/", include_in_schema=False)
    def root() -> RedirectResponse:
        return RedirectResponse("/ui/")

    @app.get("/ui", include_in_schema=False)
    def ui_root() -> RedirectResponse:
        return RedirectResponse("/ui/")

    @app.get("/ui/{path:path}", include_in_schema=False)
    def ui(path: str) -> Response:
        base = dist.resolve()
        target = (base / path).resolve()
        if path and target.is_relative_to(base) and target.is_file():
            return FileResponse(target)
        if "." in Path(path).name:
            return JSONResponse({"error": f"/ui/{path} not found"}, status_code=404)
        index = base / "index.html"
        if not index.is_file():
            return JSONResponse({"error": "the UI has not been built"}, status_code=404)
        return FileResponse(index, headers={"Cache-Control": "no-cache"})

    return app
