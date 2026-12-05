from __future__ import annotations

from pathlib import Path
from typing import Any

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import FileResponse, JSONResponse, RedirectResponse, Response
from sqlalchemy import Engine
from starlette.exceptions import HTTPException as StarletteHTTPException

from server.db import ROOT, session_factory
from server.errors import ApiError
from server.routers_feedback import router as feedback_router
from server.routers_topics import router as topics_router

WEB_DIR = ROOT / "dist" / "web"


def create_app(engine: Engine) -> FastAPI:
    app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)
    app.state.session_factory = session_factory(engine)

    @app.exception_handler(ApiError)
    async def _api_error(request: Request, exc: Exception) -> JSONResponse:
        assert isinstance(exc, ApiError)
        return JSONResponse({"error": exc.message}, status_code=exc.status)

    @app.exception_handler(RequestValidationError)
    async def _validation(request: Request, exc: Exception) -> JSONResponse:
        assert isinstance(exc, RequestValidationError)
        errors: list[dict[str, Any]] = [dict(e) for e in exc.errors()]
        message = "invalid request"
        if errors:
            loc = ".".join(str(p) for p in errors[0].get("loc", ()) if p != "body")
            msg = str(errors[0].get("msg", "invalid"))
            msg = msg.removeprefix("Value error, ")
            message = f"{loc}: {msg}" if loc else msg
        return JSONResponse({"error": message}, status_code=400)

    @app.exception_handler(StarletteHTTPException)
    async def _http_error(request: Request, exc: Exception) -> JSONResponse:
        assert isinstance(exc, StarletteHTTPException)
        detail = exc.detail if isinstance(exc.detail, str) else "request failed"
        return JSONResponse({"error": detail}, status_code=exc.status_code, headers=exc.headers)

    @app.get("/")
    def root() -> RedirectResponse:
        return RedirectResponse("/ui/")

    app.include_router(topics_router, prefix="/topics")
    app.include_router(feedback_router, prefix="/feedback")

    @app.get("/ui")
    @app.get("/ui/{full_path:path}")
    def ui(full_path: str = "") -> Response:
        if full_path:
            base = WEB_DIR.resolve()
            target = (WEB_DIR / full_path).resolve()
            if target.is_file() and base in target.parents:
                return FileResponse(target)
            if Path(full_path).suffix:
                raise ApiError(404, "not found")
        index = WEB_DIR / "index.html"
        if not index.is_file():
            raise ApiError(404, "the UI has not been built")
        return FileResponse(index)

    return app
