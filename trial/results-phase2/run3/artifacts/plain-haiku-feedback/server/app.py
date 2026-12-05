"""The FastAPI application: routers, JSON errors and the UI mount."""

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse, RedirectResponse
from sqlalchemy import Engine
from sqlalchemy.orm import Session, sessionmaker
from starlette.exceptions import HTTPException as StarletteHTTPException

from server import routes_feedback, routes_topics
from server.errors import ApiError
from server.web import register_ui


def _validation_message(exc: RequestValidationError) -> str:
    errors = exc.errors()
    if not errors:
        return "invalid request"
    first = errors[0]
    location = [str(part) for part in first.get("loc", ()) if part not in ("body", "query", "path")]
    message = str(first.get("msg", "invalid request")).removeprefix("Value error, ")
    name = ".".join(location) or "request"
    return f"{name}: {message}"


def create_app(engine: Engine) -> FastAPI:
    app = FastAPI(title="Customer feedback inbox")
    app.state.session_factory = sessionmaker[Session](bind=engine, expire_on_commit=False)

    async def api_error(_request: Request, exc: Exception) -> JSONResponse:
        if not isinstance(exc, ApiError):
            raise exc
        return JSONResponse({"error": exc.message}, status_code=exc.status)

    async def validation_error(_request: Request, exc: Exception) -> JSONResponse:
        if not isinstance(exc, RequestValidationError):
            raise exc
        return JSONResponse({"error": _validation_message(exc)}, status_code=400)

    async def http_error(_request: Request, exc: Exception) -> JSONResponse:
        if not isinstance(exc, StarletteHTTPException):
            raise exc
        return JSONResponse({"error": str(exc.detail)}, status_code=exc.status_code, headers=exc.headers)

    app.add_exception_handler(ApiError, api_error)
    app.add_exception_handler(RequestValidationError, validation_error)
    app.add_exception_handler(StarletteHTTPException, http_error)

    @app.get("/", include_in_schema=False)
    def root() -> RedirectResponse:
        return RedirectResponse("/ui/", status_code=307)

    app.include_router(routes_topics.router)
    app.include_router(routes_feedback.router)
    register_ui(app)
    return app
