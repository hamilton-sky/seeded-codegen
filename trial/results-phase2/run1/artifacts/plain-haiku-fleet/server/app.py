"""The FastAPI app: the API, the error shape, the redirect from / and the UI under /ui/."""

from pathlib import Path

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import FileResponse, JSONResponse, RedirectResponse, Response
from sqlalchemy.engine import Engine
from sqlalchemy.orm import Session, sessionmaker
from starlette.exceptions import HTTPException as StarletteHTTPException

from .db import ROOT, make_engine, migrate
from .errors import ApiError
from .readings import make_readings_router
from .vans import make_vans_router

DIST = ROOT / "dist" / "web"


def create_app(engine: Engine | None = None) -> FastAPI:
    """The app over engine. With no engine it opens and migrates an in-memory database."""
    if engine is None:
        engine = make_engine(None)
        migrate(engine)
    sessions: sessionmaker[Session] = sessionmaker(bind=engine, expire_on_commit=False)

    app = FastAPI(title="Fleet mileage log")
    app.include_router(make_vans_router(sessions), prefix="/vans")
    app.include_router(make_readings_router(sessions), prefix="/readings")

    @app.exception_handler(ApiError)
    async def api_error(_: Request, error: ApiError) -> JSONResponse:
        return JSONResponse({"error": error.message}, status_code=error.status)

    @app.exception_handler(StarletteHTTPException)
    async def http_error(_: Request, error: StarletteHTTPException) -> JSONResponse:
        return JSONResponse({"error": str(error.detail)}, status_code=error.status_code)

    @app.exception_handler(RequestValidationError)
    async def validation_error(_: Request, error: RequestValidationError) -> JSONResponse:
        messages = [str(item.get("msg", "invalid")) for item in error.errors()]
        return JSONResponse({"error": "; ".join(messages) or "invalid request"}, status_code=400)

    @app.get("/")
    async def root() -> RedirectResponse:
        return RedirectResponse("/ui/")

    @app.get("/ui")
    @app.get("/ui/{path:path}")
    async def ui(path: str = "") -> Response:
        base = DIST.resolve()
        if path:
            target = (base / path).resolve()
            if target.is_file() and target.is_relative_to(base):
                return FileResponse(target)
            if Path(path).suffix:
                raise ApiError(404, f"no file {path}")
        index = base / "index.html"
        if not index.is_file():
            raise ApiError(404, "the UI is not built: run npm run build")
        return FileResponse(index)

    return app
