from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from sqlalchemy import Engine
from sqlalchemy.orm import sessionmaker
from starlette.exceptions import HTTPException as StarletteHTTPException

from server.errors import ApiError
from server.routers import dish_lines, dishes, ingredients
from server.web import mount_ui


def create_app(engine: Engine) -> FastAPI:
    app = FastAPI(title="Menu costing", docs_url=None, redoc_url=None, openapi_url=None)
    app.state.session_factory = sessionmaker(bind=engine, expire_on_commit=False)

    @app.exception_handler(ApiError)
    async def _api_error(request: Request, exc: ApiError) -> JSONResponse:
        return JSONResponse({"error": exc.message}, status_code=exc.status)

    @app.exception_handler(RequestValidationError)
    async def _bad_body(request: Request, exc: RequestValidationError) -> JSONResponse:
        errors = exc.errors()
        message = "invalid request"
        if errors:
            loc = ".".join(str(part) for part in errors[0]["loc"] if part != "body")
            message = f"{loc}: {errors[0]['msg']}" if loc else str(errors[0]["msg"])
        return JSONResponse({"error": message}, status_code=400)

    @app.exception_handler(StarletteHTTPException)
    async def _http_error(request: Request, exc: StarletteHTTPException) -> JSONResponse:
        message = exc.detail if isinstance(exc.detail, str) else "request failed"
        return JSONResponse({"error": message}, status_code=exc.status_code)

    app.include_router(ingredients.router)
    app.include_router(dishes.router)
    app.include_router(dish_lines.router)
    mount_ui(app)
    return app
