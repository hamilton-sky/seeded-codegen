"""The FastAPI app."""

from __future__ import annotations

import os

from fastapi import FastAPI
from fastapi.responses import RedirectResponse
from sqlalchemy import Engine
from sqlalchemy.orm import sessionmaker

from server import packages, shipments, trucks
from server.db import make_engine, migrate
from server.errors import install_error_handlers
from server.static import mount_ui


def create_app(engine: Engine | None = None) -> FastAPI:
    if engine is None:
        engine = make_engine(os.environ.get("SQLITE_PATH") or None)
    migrate(engine)

    app = FastAPI(title="Freight dispatch desk", docs_url=None, redoc_url=None, openapi_url=None)
    app.state.engine = engine
    app.state.sessionmaker = sessionmaker(bind=engine)
    install_error_handlers(app)

    @app.get("/", include_in_schema=False)
    def root() -> RedirectResponse:
        return RedirectResponse("/ui/", status_code=307)

    app.include_router(trucks.router, prefix="/trucks")
    app.include_router(shipments.router, prefix="/shipments")
    app.include_router(packages.router, prefix="/packages")
    mount_ui(app)
    return app
