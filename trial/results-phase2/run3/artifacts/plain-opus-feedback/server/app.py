"""The FastAPI app: / redirect, the routers, /ui and JSON errors."""

from __future__ import annotations

from pathlib import Path

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import FileResponse, JSONResponse, RedirectResponse, Response
from sqlalchemy import Engine
from sqlalchemy.orm import sessionmaker
from starlette.exceptions import HTTPException as StarletteHTTPException

from server import feedback, topics
from server.db import ROOT, make_engine, migrate
from server.schemas import ApiError

DIST = ROOT / "dist" / "web"


def _validation_message(exc: RequestValidationError) -> str:
    errors = exc.errors()
    if not errors:
        return "invalid request"
    first = errors[0]
    loc = [str(p) for p in first.get("loc", ()) if p not in ("body", "query", "path")]
    msg = str(first.get("msg", "invalid value"))
    if first.get("type") == "json_invalid":
        return "the body is not valid JSON"
    if first.get("type") == "missing" and not loc:
        return "a JSON body is required"
    return f"{'.'.join(loc)}: {msg}" if loc else msg


def create_app(engine: Engine | None = None) -> FastAPI:
    if engine is None:
        engine = make_engine()
    migrate(engine)

    app = FastAPI(title="Feedback inbox")
    app.state.sessions = sessionmaker(bind=engine, expire_on_commit=False)

    @app.exception_handler(ApiError)
    async def api_error(_: Request, exc: ApiError) -> JSONResponse:
        return JSONResponse({"error": exc.message}, status_code=exc.status)

    @app.exception_handler(RequestValidationError)
    async def invalid(_: Request, exc: RequestValidationError) -> JSONResponse:
        return JSONResponse({"error": _validation_message(exc)}, status_code=400)

    @app.exception_handler(StarletteHTTPException)
    async def http_error(_: Request, exc: StarletteHTTPException) -> JSONResponse:
        message = exc.detail if isinstance(exc.detail, str) else "request failed"
        return JSONResponse({"error": message}, status_code=exc.status_code, headers=exc.headers)

    @app.get("/", include_in_schema=False)
    def root() -> RedirectResponse:
        return RedirectResponse("/ui/", status_code=302)

    app.include_router(topics.router, prefix="/topics")
    app.include_router(feedback.router, prefix="/feedback")

    @app.get("/ui", include_in_schema=False)
    @app.get("/ui/{path:path}", include_in_schema=False)
    def ui(path: str = "") -> Response:
        base = DIST.resolve()
        if path:
            target = (base / path).resolve()
            if target.is_relative_to(base) and target.is_file():
                return FileResponse(target)
            if "." in Path(path).name:
                return JSONResponse({"error": f"/ui/{path} not found"}, status_code=404)
        index = base / "index.html"
        if not index.is_file():
            return JSONResponse({"error": "the UI is not built; run npm run build"}, status_code=404)
        return FileResponse(index, headers={"Cache-Control": "no-cache"})

    return app
