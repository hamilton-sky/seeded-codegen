"""The FastAPI app: API routers, the UI under /ui and JSON errors."""

from __future__ import annotations

from pathlib import Path

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import FileResponse, JSONResponse, RedirectResponse, Response
from sqlalchemy import Engine
from starlette.exceptions import HTTPException as StarletteHTTPException

from .db import ROOT, make_engine, make_sessionmaker, migrate
from .errors import ApiError
from .routers import dish_lines, dishes, ingredients

DIST = ROOT / "dist" / "web"


def _validation_message(exc: RequestValidationError) -> str:
    parts: list[str] = []
    for err in exc.errors():
        loc = [str(p) for p in err.get("loc", ()) if p != "body"]
        msg = str(err.get("msg", "invalid value"))
        if err.get("type") == "missing":
            msg = "is required"
        elif msg.startswith("Value error, "):
            msg = msg[len("Value error, ") :]
        parts.append(f"{'.'.join(loc)}: {msg}" if loc else msg)
    return "; ".join(parts) or "invalid request"


def create_app(engine: Engine | None = None) -> FastAPI:
    if engine is None:
        engine = make_engine()
        migrate(engine)
    app = FastAPI(title="Menu costing")
    app.state.engine = engine
    app.state.sessionmaker = make_sessionmaker(engine)

    @app.exception_handler(ApiError)
    async def api_error(_req: Request, exc: ApiError) -> JSONResponse:
        return JSONResponse({"error": exc.message}, status_code=exc.status)

    @app.exception_handler(RequestValidationError)
    async def invalid(_req: Request, exc: RequestValidationError) -> JSONResponse:
        return JSONResponse({"error": _validation_message(exc)}, status_code=400)

    @app.exception_handler(StarletteHTTPException)
    async def http_error(_req: Request, exc: StarletteHTTPException) -> JSONResponse:
        message = exc.detail if isinstance(exc.detail, str) else "error"
        if exc.status_code == 404:
            message = "not found"
        return JSONResponse({"error": message}, status_code=exc.status_code)

    @app.get("/", include_in_schema=False)
    async def root() -> RedirectResponse:
        return RedirectResponse("/ui/", status_code=307)

    app.include_router(ingredients.router, prefix="/ingredients")
    app.include_router(dishes.router, prefix="/dishes")
    app.include_router(dish_lines.router, prefix="/dish-lines")

    @app.get("/ui", include_in_schema=False)
    async def ui_root() -> RedirectResponse:
        return RedirectResponse("/ui/", status_code=307)

    @app.get("/ui/{path:path}", include_in_schema=False)
    async def ui(path: str) -> Response:
        base = DIST.resolve()
        target = (base / path).resolve()
        if path and target.is_relative_to(base) and target.is_file():
            return FileResponse(target)
        if Path(path).suffix:
            raise ApiError(404, "not found")
        index = base / "index.html"
        if not index.is_file():
            raise ApiError(404, "the UI is not built: run npm run build")
        return FileResponse(index, headers={"Cache-Control": "no-cache"})

    return app
