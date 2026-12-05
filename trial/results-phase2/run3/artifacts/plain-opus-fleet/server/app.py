"""The FastAPI app: routers, the UI under /ui and JSON errors."""

from __future__ import annotations

from pathlib import Path

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import FileResponse, JSONResponse, RedirectResponse, Response
from sqlalchemy import Engine
from starlette.exceptions import HTTPException as StarletteHTTPException

from . import readings, vans
from .db import ROOT
from .schemas import ApiError

DIST = ROOT / "dist" / "web"


def create_app(engine: Engine, dist: Path = DIST) -> FastAPI:
    app = FastAPI(title="Fleet mileage log", docs_url=None, redoc_url=None)
    app.state.engine = engine

    @app.exception_handler(ApiError)
    async def _api_error(_r: Request, exc: ApiError) -> JSONResponse:
        return JSONResponse({"error": exc.message}, status_code=exc.status)

    @app.exception_handler(RequestValidationError)
    async def _invalid(_r: Request, exc: RequestValidationError) -> JSONResponse:
        msgs = [
            f"{'.'.join(str(p) for p in e.get('loc', ()))}: {e.get('msg', 'invalid')}"
            for e in exc.errors()
        ]
        return JSONResponse({"error": "; ".join(msgs) or "invalid request"}, status_code=400)

    @app.exception_handler(StarletteHTTPException)
    async def _http(_r: Request, exc: StarletteHTTPException) -> JSONResponse:
        msg = exc.detail if isinstance(exc.detail, str) else "request failed"
        if exc.status_code == 404:
            msg = "not found"
        return JSONResponse({"error": msg}, status_code=exc.status_code)

    @app.exception_handler(Exception)
    async def _crash(_r: Request, _exc: Exception) -> JSONResponse:
        return JSONResponse({"error": "internal error"}, status_code=500)

    app.include_router(vans.router, prefix="/vans")
    app.include_router(readings.router, prefix="/readings")

    @app.get("/", include_in_schema=False)
    async def _root() -> RedirectResponse:
        return RedirectResponse("/ui/", status_code=302)

    @app.get("/ui", include_in_schema=False)
    async def _ui_root() -> RedirectResponse:
        return RedirectResponse("/ui/", status_code=302)

    @app.get("/ui/{rest:path}", include_in_schema=False)
    async def _ui(rest: str) -> Response:
        base = dist.resolve()
        if rest:
            target = (base / rest).resolve()
            if target.is_relative_to(base) and target.is_file():
                return FileResponse(target)
            if "." in rest.rsplit("/", 1)[-1]:
                return JSONResponse({"error": "not found"}, status_code=404)
        index = base / "index.html"
        if not index.is_file():
            return JSONResponse({"error": "the UI is not built"}, status_code=404)
        return FileResponse(index, headers={"Cache-Control": "no-cache"})

    return app
