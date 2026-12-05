"""The FastAPI app: API routers, the UI under /ui and JSON errors."""

from __future__ import annotations

from pathlib import Path

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import FileResponse, JSONResponse, RedirectResponse, Response
from sqlalchemy import Engine
from starlette.exceptions import HTTPException as StarletteHTTPException

from server import handlings, samples
from server.common import ApiError, validation_message
from server.db import ROOT, Database, make_engine, migrate

DIST = ROOT / "dist" / "web"


def create_app(engine: Engine | None = None, *, run_migrations: bool = True) -> FastAPI:
    if engine is None:
        engine = make_engine()
    if run_migrations:
        migrate(engine)
    app = FastAPI(title="Lab sample register", docs_url=None, redoc_url=None, openapi_url=None)
    app.state.db = Database(engine)

    @app.exception_handler(ApiError)
    async def api_error(_: Request, exc: ApiError) -> JSONResponse:
        return JSONResponse({"error": exc.message}, status_code=exc.status)

    @app.exception_handler(RequestValidationError)
    async def invalid(_: Request, exc: RequestValidationError) -> JSONResponse:
        return JSONResponse({"error": validation_message(list(exc.errors()))}, status_code=400)

    @app.exception_handler(StarletteHTTPException)
    async def http_error(_: Request, exc: StarletteHTTPException) -> JSONResponse:
        message = exc.detail if isinstance(exc.detail, str) else "Request failed"
        if exc.status_code == 404:
            message = "Not found"
        return JSONResponse({"error": message}, status_code=exc.status_code)

    @app.get("/", include_in_schema=False)
    def root() -> RedirectResponse:
        return RedirectResponse("/ui/", status_code=307)

    app.include_router(samples.router, prefix="/samples")
    app.include_router(handlings.router, prefix="/handlings")

    @app.get("/ui", include_in_schema=False)
    def ui_root() -> RedirectResponse:
        return RedirectResponse("/ui/", status_code=307)

    @app.get("/ui/{path:path}", include_in_schema=False)
    def ui(path: str) -> Response:
        base = DIST.resolve()
        if path:
            target = (base / path).resolve()
            if target.is_relative_to(base) and target.is_file():
                return FileResponse(target)
            if "." in Path(path).name:
                raise ApiError(404, "Not found")
        index = base / "index.html"
        if not index.is_file():
            raise ApiError(404, "UI not built; run npm run build")
        return FileResponse(index, headers={"Cache-Control": "no-cache"})

    return app
