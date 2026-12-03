"""The FastAPI app: API routers, the / redirect, the UI under /ui, JSON errors."""

from pathlib import Path

from fastapi import FastAPI
from fastapi.responses import FileResponse, RedirectResponse
from sqlalchemy import Engine
from sqlalchemy.orm import sessionmaker

from server import packages, shipments, trucks
from server.db import ROOT
from server.errors import install_error_handlers, not_found

DIST = ROOT / "dist" / "web"


def _ui_file(path: str) -> Path:
    base = DIST.resolve()
    if path:
        candidate = (base / path).resolve()
        if candidate.is_relative_to(base) and candidate.is_file():
            return candidate
        if "." in path.rsplit("/", 1)[-1]:
            raise not_found(f"File {path} not found")
    index = base / "index.html"
    if not index.is_file():
        raise not_found("The UI has not been built (run npm run build)")
    return index


def create_app(engine: Engine) -> FastAPI:
    app = FastAPI(title="Freight dispatch desk", docs_url=None, redoc_url=None, openapi_url=None)
    app.state.sessions = sessionmaker(bind=engine, expire_on_commit=False)
    install_error_handlers(app)

    app.include_router(trucks.router, prefix="/trucks")
    app.include_router(shipments.router, prefix="/shipments")
    app.include_router(packages.router, prefix="/packages")

    @app.get("/", include_in_schema=False)
    def root() -> RedirectResponse:
        return RedirectResponse("/ui/", status_code=307)

    @app.get("/ui", include_in_schema=False)
    def ui_root() -> FileResponse:
        return FileResponse(_ui_file(""))

    @app.get("/ui/{path:path}", include_in_schema=False)
    def ui(path: str) -> FileResponse:
        file = _ui_file(path)
        headers = {"Cache-Control": "no-cache"} if file.name == "index.html" else None
        return FileResponse(file, headers=headers)

    return app
