"""The FastAPI app: one router per resource, JSON errors, and the UI under /ui/."""

from pathlib import Path

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import FileResponse, JSONResponse, RedirectResponse
from sqlalchemy import Engine
from starlette.exceptions import HTTPException as StarletteHTTPException

from server import courses, enrolments, students
from server.common import ApiError


def create_app(engine: Engine, web_dir: Path) -> FastAPI:
    app = FastAPI(title="Course registrar", docs_url=None, redoc_url=None, openapi_url=None)
    app.state.engine = engine
    _install_error_handlers(app)
    app.include_router(courses.router)
    app.include_router(students.router)
    app.include_router(enrolments.router)
    _install_ui(app, web_dir)
    return app


def _install_error_handlers(app: FastAPI) -> None:
    @app.exception_handler(ApiError)
    async def api_error(_request: Request, exc: ApiError) -> JSONResponse:
        return JSONResponse({"error": exc.message}, status_code=exc.status)

    @app.exception_handler(RequestValidationError)
    async def validation_error(_request: Request, _exc: RequestValidationError) -> JSONResponse:
        return JSONResponse({"error": "the request is invalid"}, status_code=400)

    @app.exception_handler(StarletteHTTPException)
    async def http_error(_request: Request, exc: StarletteHTTPException) -> JSONResponse:
        return JSONResponse({"error": str(exc.detail)}, status_code=exc.status_code, headers=exc.headers)


def _install_ui(app: FastAPI, web_dir: Path) -> None:
    root = web_dir.resolve()

    def serve(rest: str) -> FileResponse:
        if rest:
            target = (root / rest).resolve()
            if target.is_file() and target.is_relative_to(root):
                return FileResponse(target)
            if Path(rest).suffix:
                raise ApiError(404, "no such file")
        index = root / "index.html"
        if not index.is_file():
            raise ApiError(404, "the UI has not been built; run npm run build")
        return FileResponse(index)

    @app.get("/", include_in_schema=False)
    def home() -> RedirectResponse:
        return RedirectResponse("/ui/")

    @app.get("/ui", include_in_schema=False)
    def ui_root() -> FileResponse:
        return serve("")

    @app.get("/ui/{rest:path}", include_in_schema=False)
    def ui(rest: str) -> FileResponse:
        return serve(rest)
