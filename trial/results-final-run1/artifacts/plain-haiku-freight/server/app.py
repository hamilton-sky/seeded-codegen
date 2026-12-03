"""The FastAPI app: the JSON API at the root, the built UI under /ui/, and / redirecting there."""

from __future__ import annotations

from pathlib import Path

from fastapi import FastAPI, Response
from fastapi.responses import FileResponse, RedirectResponse

from server.db import ROOT, make_engine, make_sessionmaker, migrate
from server.errors import error_response, install_error_handlers
from server.routers import packages, shipments, trucks

DIST = ROOT / "dist" / "web"


def create_app(database_url: str = ":memory:") -> FastAPI:
    engine = make_engine(database_url)
    migrate(engine)

    app = FastAPI(
        title="Freight dispatch desk",
        docs_url=None,
        redoc_url=None,
        openapi_url=None,
    )
    app.state.engine = engine
    app.state.sessionmaker = make_sessionmaker(engine)
    install_error_handlers(app)

    app.include_router(trucks.router)
    app.include_router(shipments.router)
    app.include_router(packages.router)

    @app.get("/", include_in_schema=False)
    async def root() -> Response:
        return RedirectResponse("/ui/")

    @app.get("/ui", include_in_schema=False)
    @app.get("/ui/{rest:path}", include_in_schema=False)
    async def serve_ui(rest: str = "") -> Response:
        return serve_ui_path(rest)

    return app


def serve_ui_path(rest: str) -> Response:
    """Files under dist/web as they are; index.html for client routes (paths with no extension)."""
    if not DIST.is_dir():
        return error_response(404, "the UI is not built: run npm run build")
    root = DIST.resolve()
    if rest:
        candidate = (root / rest).resolve()
        if candidate.is_file() and (candidate == root or root in candidate.parents):
            return FileResponse(candidate)
        if "." in Path(rest).name:
            return error_response(404, "not found")
    index = root / "index.html"
    if not index.is_file():
        return error_response(404, "the UI is not built: run npm run build")
    return FileResponse(index)
