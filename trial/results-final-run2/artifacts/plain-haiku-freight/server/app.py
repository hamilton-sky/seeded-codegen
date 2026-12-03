"""The FastAPI application: one router per resource, JSON errors, and the UI."""

from fastapi import FastAPI
from sqlalchemy import Engine
from sqlalchemy.orm import Session, sessionmaker

from server.errors import install_error_handlers
from server.routers import packages, shipments, trucks
from server.ui import install_ui


def create_app(engine: Engine) -> FastAPI:
    app = FastAPI(title="Freight dispatch desk", docs_url=None, redoc_url=None, openapi_url=None)
    app.state.session_factory = sessionmaker(bind=engine, class_=Session, expire_on_commit=False)
    install_error_handlers(app)
    app.include_router(trucks.router)
    app.include_router(shipments.router)
    app.include_router(packages.router)
    install_ui(app)
    return app
