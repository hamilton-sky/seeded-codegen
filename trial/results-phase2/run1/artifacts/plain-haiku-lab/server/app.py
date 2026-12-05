from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse, RedirectResponse
from starlette.exceptions import HTTPException as StarletteHTTPException

from server.db import make_engine, make_session_factory, migrate
from server.errors import ApiError
from server.handlings import router as handlings_router
from server.handlings import sample_log_router
from server.samples import router as samples_router
from server.ui import router as ui_router


async def _api_error(request: Request, exc: Exception) -> JSONResponse:
    assert isinstance(exc, ApiError)
    return JSONResponse({"error": exc.message}, status_code=exc.status)


async def _validation_error(request: Request, exc: Exception) -> JSONResponse:
    assert isinstance(exc, RequestValidationError)
    first = exc.errors()[0]
    where = ".".join(str(part) for part in first["loc"] if part not in ("body", "query"))
    message = f"{where}: {first['msg']}" if where else str(first["msg"])
    return JSONResponse({"error": message}, status_code=400)


async def _http_error(request: Request, exc: Exception) -> JSONResponse:
    assert isinstance(exc, StarletteHTTPException)
    return JSONResponse({"error": str(exc.detail)}, status_code=exc.status_code)


def create_app(sqlite_path: str | None = None) -> FastAPI:
    """The app over an in-memory database, or over the SQLite file at sqlite_path."""
    engine = make_engine(sqlite_path)
    migrate(engine)

    app = FastAPI(title="Lab sample register")
    app.state.session_factory = make_session_factory(engine)
    app.add_exception_handler(ApiError, _api_error)
    app.add_exception_handler(RequestValidationError, _validation_error)
    app.add_exception_handler(StarletteHTTPException, _http_error)

    @app.get("/", include_in_schema=False)
    def root() -> RedirectResponse:
        return RedirectResponse("/ui/")

    app.include_router(samples_router, prefix="/samples")
    app.include_router(sample_log_router, prefix="/samples")
    app.include_router(handlings_router, prefix="/handlings")
    app.include_router(ui_router)
    return app
