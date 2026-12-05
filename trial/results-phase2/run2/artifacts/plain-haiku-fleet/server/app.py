"""The FastAPI app: one router per resource, the UI, and the JSON error shape."""

import threading

from fastapi import FastAPI
from fastapi.responses import RedirectResponse
from sqlalchemy.orm import sessionmaker

from server.db import make_engine, migrate
from server.errors import install_error_handlers
from server.readings import router as readings_router
from server.vans import router as vans_router
from server.web import router as web_router


def create_app(sqlite_path: str | None = None) -> FastAPI:
    engine = make_engine(sqlite_path)
    migrate(engine)

    app = FastAPI(title="Fleet mileage log")
    app.state.sessions = sessionmaker(bind=engine, expire_on_commit=False)
    app.state.lock = threading.Lock()
    install_error_handlers(app)

    @app.get("/", include_in_schema=False)
    def root() -> RedirectResponse:
        return RedirectResponse("/ui/")

    app.include_router(vans_router)
    app.include_router(readings_router)
    app.include_router(web_router)
    return app
