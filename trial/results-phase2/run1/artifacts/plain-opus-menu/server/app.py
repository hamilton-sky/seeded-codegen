"""The FastAPI app."""

from __future__ import annotations

from pathlib import Path

from fastapi import FastAPI
from fastapi.responses import FileResponse, RedirectResponse, Response
from sqlalchemy import Engine

from server import dish_lines, dishes, errors, ingredients
from server.db import ROOT, Database

DIST = ROOT / "dist" / "web"


def create_app(engine: Engine, dist: Path = DIST) -> FastAPI:
    app = FastAPI(
        title="Menu costing",
        docs_url=None,
        redoc_url=None,
        openapi_url=None,
        telemetry={
            "tracing": False,
            "metrics": False,
            "logs": False,
            "operation_spans": False,
            "auto_configure": False,
        },
    )
    app.state.db = Database(engine)
    errors.install(app)

    @app.get("/", include_in_schema=False)
    async def root() -> RedirectResponse:
        return RedirectResponse("/ui/", status_code=302)

    app.include_router(ingredients.router, prefix="/ingredients")
    app.include_router(dishes.router, prefix="/dishes")
    app.include_router(dish_lines.router, prefix="/dish-lines")

    @app.get("/ui", include_in_schema=False)
    async def ui_root() -> RedirectResponse:
        return RedirectResponse("/ui/", status_code=302)

    @app.get("/ui/{path:path}", include_in_schema=False)
    async def ui(path: str) -> Response:
        base = dist.resolve()
        target = (base / path).resolve()
        if path and target.is_file() and target.is_relative_to(base):
            return FileResponse(target)
        last = path.rstrip("/").rsplit("/", 1)[-1]
        if "." in last:
            raise errors.not_found("Not found")
        index = base / "index.html"
        if not index.is_file():
            raise errors.not_found("The UI has not been built: run npm run build")
        return FileResponse(index, headers={"Cache-Control": "no-cache"})

    return app
