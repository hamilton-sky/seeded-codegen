"""The FastAPI app: / redirect, one router per resource, /ui, JSON errors."""

from __future__ import annotations

from pathlib import Path

from fastapi import FastAPI
from fastapi.responses import FileResponse, RedirectResponse
from sqlalchemy.engine import Engine

from server import errors, handlings, samples
from server.db import ROOT, Database, make_engine, migrate

DIST = ROOT / "dist" / "web"


def create_app(engine: Engine | None = None, dist: Path = DIST) -> FastAPI:
    if engine is None:
        engine = make_engine(None)
        migrate(engine)
    app = FastAPI(title="Lab sample register", docs_url=None, redoc_url=None, openapi_url=None)
    app.state.db = Database(engine)
    errors.install(app)

    app.include_router(samples.router, prefix="/samples")
    app.include_router(handlings.sample_log, prefix="/samples")
    app.include_router(handlings.router, prefix="/handlings")

    @app.get("/", include_in_schema=False)
    def root() -> RedirectResponse:
        return RedirectResponse("/ui/", status_code=302)

    @app.get("/ui", include_in_schema=False)
    def ui_root() -> RedirectResponse:
        return RedirectResponse("/ui/", status_code=302)

    @app.get("/ui/{path:path}", include_in_schema=False)
    def ui(path: str) -> FileResponse:
        base = dist.resolve()
        target = (base / path).resolve()
        if path and target.is_file() and target.is_relative_to(base):
            return FileResponse(target)
        last = path.rsplit("/", 1)[-1]
        if "." in last:
            raise errors.not_found(f"No file {path}")
        index = base / "index.html"
        if not index.is_file():
            raise errors.not_found("The UI is not built; run npm run build")
        return FileResponse(index, headers={"Cache-Control": "no-cache"})

    return app
