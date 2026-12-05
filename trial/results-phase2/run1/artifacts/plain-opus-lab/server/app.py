"""The FastAPI app: the / redirect, the routers, the UI under /ui and JSON errors."""

from typing import Any

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import FileResponse, JSONResponse, RedirectResponse, Response
from sqlalchemy import Engine
from starlette.exceptions import HTTPException as StarletteHTTPException

from server import handlings, samples
from server.common import ApiError
from server.db import ROOT, Database, make_engine, migrate

DIST = (ROOT / "dist" / "web").resolve()


def _validation_message(exc: RequestValidationError) -> str:
    errors: list[Any] = list(exc.errors())
    if not errors:
        return "invalid request"
    first = errors[0]
    loc = [str(part) for part in first.get("loc", ()) if part != "body"]
    msg = str(first.get("msg", "invalid value"))
    msg = msg.removeprefix("Value error, ")
    if first.get("type") == "json_invalid":
        return "the body is not valid JSON"
    if first.get("type") == "missing" and not loc:
        return "a JSON body is required"
    name = ".".join(loc)
    if not name or msg.startswith(name):
        return msg
    return f"{name}: {msg}"


def create_app(engine: Engine | None = None) -> FastAPI:
    engine = engine if engine is not None else make_engine(None)
    migrate(engine)
    app = FastAPI(
        title="Lab sample register",
        docs_url=None,
        redoc_url=None,
        openapi_url=None,
        # The built-in OpenTelemetry hooks are not used; the logs hook also breaks
        # against the installed opentelemetry release.
        telemetry={"tracing": False, "metrics": False, "logs": False},
    )
    app.state.database = Database(engine)

    @app.exception_handler(ApiError)
    async def api_error(_: Request, exc: ApiError) -> JSONResponse:
        return JSONResponse({"error": exc.message}, status_code=exc.status)

    @app.exception_handler(RequestValidationError)
    async def invalid(_: Request, exc: RequestValidationError) -> JSONResponse:
        return JSONResponse({"error": _validation_message(exc)}, status_code=400)

    @app.exception_handler(StarletteHTTPException)
    async def http_error(_: Request, exc: StarletteHTTPException) -> JSONResponse:
        message = exc.detail if isinstance(exc.detail, str) else "request failed"
        if exc.status_code == 404:
            message = "not found"
        return JSONResponse({"error": message}, status_code=exc.status_code)

    @app.exception_handler(Exception)
    async def crash(_: Request, exc: Exception) -> JSONResponse:
        return JSONResponse({"error": "internal error"}, status_code=500)

    @app.get("/", include_in_schema=False)
    def root() -> RedirectResponse:
        return RedirectResponse("/ui/", status_code=302)

    app.include_router(samples.router, prefix="/samples")
    app.include_router(handlings.router, prefix="/handlings")

    @app.get("/ui", include_in_schema=False)
    def ui_root() -> RedirectResponse:
        return RedirectResponse("/ui/", status_code=302)

    @app.get("/ui/{path:path}", include_in_schema=False)
    def ui(path: str) -> Response:
        index = DIST / "index.html"
        if path:
            target = (DIST / path).resolve()
            if target.is_relative_to(DIST) and target.is_file():
                return FileResponse(target)
            if "." in path.rsplit("/", 1)[-1]:
                raise ApiError(404, "not found")
        if not index.is_file():
            raise ApiError(404, "the UI is not built; run npm run build")
        return FileResponse(index, headers={"Cache-Control": "no-cache"})

    return app
