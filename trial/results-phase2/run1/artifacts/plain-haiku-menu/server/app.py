from typing import Any

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse, RedirectResponse
from sqlalchemy import Engine
from sqlalchemy.orm import sessionmaker
from starlette.exceptions import HTTPException as StarletteHTTPException

from .errors import ApiError
from .routes import dish_lines, dishes, ingredients
from .web import router as web_router


def _json_error(status: int, message: str) -> JSONResponse:
    return JSONResponse({"error": message}, status_code=status)


async def _api_error(_request: Request, exc: Exception) -> JSONResponse:
    assert isinstance(exc, ApiError)
    return _json_error(exc.status, exc.message)


async def _validation_error(_request: Request, exc: Exception) -> JSONResponse:
    assert isinstance(exc, RequestValidationError)
    messages: list[str] = []
    for err in exc.errors():
        loc = [str(part) for part in err["loc"] if part not in ("body", "query")]
        text = str(err["msg"])
        messages.append(f"{'.'.join(loc)}: {text}" if loc else text)
    return _json_error(400, "; ".join(messages) or "Invalid request")


async def _http_error(_request: Request, exc: Exception) -> JSONResponse:
    assert isinstance(exc, StarletteHTTPException)
    detail: Any = exc.detail
    return _json_error(exc.status_code, str(detail))


def create_app(engine: Engine) -> FastAPI:
    app = FastAPI(title="Menu costing", docs_url=None, redoc_url=None, openapi_url=None)
    app.state.session_factory = sessionmaker(bind=engine, expire_on_commit=False)
    app.add_exception_handler(ApiError, _api_error)
    app.add_exception_handler(RequestValidationError, _validation_error)
    app.add_exception_handler(StarletteHTTPException, _http_error)

    app.include_router(ingredients.router, prefix="/ingredients")
    app.include_router(dishes.router, prefix="/dishes")
    app.include_router(dish_lines.router, prefix="/dish-lines")
    app.include_router(web_router)

    @app.get("/", include_in_schema=False)
    def root() -> RedirectResponse:
        return RedirectResponse("/ui/")

    return app
