"""The FastAPI app: / redirect, the resource routers, the UI under /ui and JSON errors."""

from __future__ import annotations

from pathlib import Path

from fastapi import FastAPI
from fastapi.responses import FileResponse, RedirectResponse, Response
from sqlalchemy import Engine

from . import errors
from .db import ROOT, make_engine, make_sessionmaker, run_migrations
from .routers import dish_lines, dishes, ingredients

WEB = ROOT / "dist" / "web"


def create_app(engine: Engine | None = None, web_dir: Path = WEB) -> FastAPI:
    if engine is None:
        engine = make_engine()
    run_migrations(engine)

    app = FastAPI(title="Menu costing", docs_url=None, redoc_url=None, openapi_url=None)
    app.state.sessionmaker = make_sessionmaker(engine)
    errors.install(app)

    app.include_router(ingredients.router, prefix="/ingredients")
    app.include_router(dishes.router, prefix="/dishes")
    app.include_router(dish_lines.router, prefix="/dish-lines")

    @app.get("/", include_in_schema=False)
    async def root() -> RedirectResponse:
        return RedirectResponse("/ui/", status_code=302)

    @app.get("/ui", include_in_schema=False)
    async def ui_root() -> RedirectResponse:
        return RedirectResponse("/ui/", status_code=302)

    @app.get("/ui/{rest:path}", include_in_schema=False)
    async def ui(rest: str) -> Response:
        base = web_dir.resolve()
        if rest:
            target = (base / rest).resolve()
            if target.is_relative_to(base) and target.is_file():
                return FileResponse(target)
            if "." in rest.rsplit("/", 1)[-1]:
                raise errors.not_found("file")
        index = base / "index.html"
        if not index.is_file():
            raise errors.not_found("UI build (run npm run build)")
        return FileResponse(index, headers={"Cache-Control": "no-cache"})

    return app
