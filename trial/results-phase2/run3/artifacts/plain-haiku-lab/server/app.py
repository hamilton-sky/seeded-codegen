from __future__ import annotations

from fastapi import FastAPI
from fastapi.responses import RedirectResponse
from sqlalchemy import Engine
from sqlalchemy.orm import sessionmaker

from .errors import register_errors
from .handlings import router as handlings_router
from .samples import router as samples_router
from .ui import add_ui_routes


def create_app(engine: Engine) -> FastAPI:
    app = FastAPI(
        title="Sample register",
        docs_url=None,
        redoc_url=None,
        openapi_url=None,
    )
    app.state.sessions = sessionmaker(bind=engine, expire_on_commit=False)
    register_errors(app)
    app.include_router(samples_router, prefix="/samples")
    app.include_router(handlings_router, prefix="/handlings")
    add_ui_routes(app)

    @app.get("/", include_in_schema=False)
    def root() -> RedirectResponse:
        return RedirectResponse("/ui/")

    return app
