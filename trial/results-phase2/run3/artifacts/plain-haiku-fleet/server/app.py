from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse, RedirectResponse
from starlette.exceptions import HTTPException as StarletteHTTPException

from server.db import make_engine, make_session_factory, migrate
from server.domain import ApiError
from server.readings import router as readings_router
from server.schemas import validation_message
from server.ui import register_ui
from server.vans import router as vans_router


def _error(status: int, message: str) -> JSONResponse:
    return JSONResponse(status_code=status, content={"error": message})


async def _api_error(request: Request, exc: Exception) -> JSONResponse:
    if isinstance(exc, ApiError):
        return _error(exc.status, exc.message)
    return _error(500, "unexpected error")


async def _validation_error(request: Request, exc: Exception) -> JSONResponse:
    if isinstance(exc, RequestValidationError):
        return _error(400, validation_message(exc.errors()))
    return _error(400, "the request is not valid")


async def _http_error(request: Request, exc: Exception) -> JSONResponse:
    if isinstance(exc, StarletteHTTPException):
        return _error(exc.status_code, str(exc.detail))
    return _error(500, "unexpected error")


def create_app(database_url: str) -> FastAPI:
    engine = make_engine(database_url)
    migrate(engine)

    app = FastAPI(title="Fleet mileage log")
    app.state.session_factory = make_session_factory(engine)
    app.add_exception_handler(ApiError, _api_error)
    app.add_exception_handler(RequestValidationError, _validation_error)
    app.add_exception_handler(StarletteHTTPException, _http_error)

    app.include_router(vans_router, prefix="/vans")
    app.include_router(readings_router, prefix="/readings")
    register_ui(app)

    @app.get("/", include_in_schema=False)
    def root() -> RedirectResponse:
        return RedirectResponse("/ui/")

    return app
