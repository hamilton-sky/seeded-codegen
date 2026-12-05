from __future__ import annotations

from pathlib import Path

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import FileResponse, JSONResponse, RedirectResponse
from sqlalchemy.orm import Session, sessionmaker
from starlette.exceptions import HTTPException as StarletteHTTPException

from server.common import ApiError, first_message
from server.feedback import router as feedback_router
from server.topics import router as topics_router

ROOT = Path(__file__).resolve().parent.parent
DIST = ROOT / "dist" / "web"


def create_app(sessions: sessionmaker[Session]) -> FastAPI:
    app = FastAPI(title="Customer feedback inbox")
    app.state.sessions = sessions
    app.include_router(topics_router, prefix="/topics")
    app.include_router(feedback_router, prefix="/feedback")

    @app.exception_handler(ApiError)
    async def api_error(_request: Request, exc: ApiError) -> JSONResponse:
        return JSONResponse({"error": exc.message}, status_code=exc.status)

    @app.exception_handler(RequestValidationError)
    async def invalid_request(_request: Request, exc: RequestValidationError) -> JSONResponse:
        return JSONResponse({"error": first_message(exc.errors())}, status_code=400)

    @app.exception_handler(StarletteHTTPException)
    async def http_error(_request: Request, exc: StarletteHTTPException) -> JSONResponse:
        message = exc.detail if isinstance(exc.detail, str) else "not found"
        return JSONResponse({"error": message}, status_code=exc.status_code)

    @app.get("/", include_in_schema=False)
    def root() -> RedirectResponse:
        return RedirectResponse("/ui/")

    @app.get("/ui", include_in_schema=False)
    @app.get("/ui/{path:path}", include_in_schema=False)
    def ui(path: str = "") -> FileResponse:
        index = DIST / "index.html"
        if not index.is_file():
            raise ApiError(404, "the UI is not built; run npm run build")
        if path:
            target = (DIST / path).resolve()
            if target.is_relative_to(DIST.resolve()) and target.is_file():
                return FileResponse(target)
            if Path(path).suffix:
                raise ApiError(404, "not found")
        return FileResponse(index)

    return app
