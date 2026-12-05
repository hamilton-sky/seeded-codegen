from __future__ import annotations

from pathlib import Path

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import FileResponse, JSONResponse, RedirectResponse, Response
from pydantic import ValidationError
from sqlalchemy.engine import Engine
from sqlalchemy.orm import sessionmaker
from starlette.exceptions import HTTPException as StarletteHTTPException

from . import readings, vans
from .db import ROOT, make_engine, migrate
from .errors import ApiError

DIST = ROOT / "dist" / "web"


def _validation_message(exc: RequestValidationError) -> str:
    errors = exc.errors()
    if not errors:
        return "invalid input"
    first = errors[0]
    loc = ".".join(str(p) for p in first.get("loc", ()) if p not in ("body", "query", "path"))
    msg = str(first.get("msg", "invalid input"))
    return f"{loc}: {msg}" if loc else msg


def create_app(engine: Engine | None = None) -> FastAPI:
    if engine is None:
        engine = make_engine()
        migrate(engine)
    app = FastAPI(
        title="Fleet mileage log",
        docs_url=None,
        redoc_url=None,
        openapi_url=None,
        # The bundled OpenTelemetry bridge breaks against the installed
        # opentelemetry API, and this app exports no telemetry anyway.
        telemetry={"tracing": False, "metrics": False, "logs": False},
    )
    app.state.session_factory = sessionmaker(bind=engine, expire_on_commit=False)

    @app.exception_handler(ApiError)
    async def _api_error(_req: Request, exc: ApiError) -> JSONResponse:
        return JSONResponse({"error": exc.message}, status_code=exc.status)

    @app.exception_handler(RequestValidationError)
    async def _req_invalid(_req: Request, exc: RequestValidationError) -> JSONResponse:
        return JSONResponse({"error": _validation_message(exc)}, status_code=400)

    @app.exception_handler(ValidationError)
    async def _invalid(_req: Request, exc: ValidationError) -> JSONResponse:
        return JSONResponse({"error": str(exc.errors()[0].get("msg"))}, status_code=400)

    @app.exception_handler(StarletteHTTPException)
    async def _http(_req: Request, exc: StarletteHTTPException) -> JSONResponse:
        message = exc.detail if isinstance(exc.detail, str) else "error"
        if exc.status_code == 404:
            message = "not found"
        return JSONResponse({"error": message}, status_code=exc.status_code)

    @app.get("/", include_in_schema=False)
    async def _root() -> RedirectResponse:
        return RedirectResponse("/ui/", status_code=307)

    app.include_router(vans.router, prefix="/vans")
    app.include_router(readings.router, prefix="/readings")

    @app.get("/ui", include_in_schema=False)
    @app.get("/ui/{path:path}", include_in_schema=False)
    async def _ui(path: str = "") -> Response:
        root = DIST.resolve()
        if path:
            target = (root / path).resolve()
            if target.is_relative_to(root) and target.is_file():
                return FileResponse(target)
            if "." in Path(path).name:
                return JSONResponse({"error": "not found"}, status_code=404)
        index = root / "index.html"
        if not index.is_file():
            return JSONResponse({"error": "the UI is not built"}, status_code=404)
        return FileResponse(index, headers={"Cache-Control": "no-cache"})

    return app
