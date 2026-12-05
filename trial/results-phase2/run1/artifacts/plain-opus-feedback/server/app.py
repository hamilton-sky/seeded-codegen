"""The FastAPI app: / redirect, the routers, the built UI under /ui and JSON errors."""

from pathlib import Path

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import FileResponse, JSONResponse, RedirectResponse, Response
from starlette.exceptions import HTTPException as StarletteHTTPException

from server import feedback, topics
from server.db import ROOT, make_engine, make_sessionmaker, migrate

DIST = ROOT / "dist" / "web"


def _validation_message(exc: RequestValidationError) -> str:
    errors = list(exc.errors())
    if not errors:
        return "Invalid request"
    first = errors[0]
    loc_parts = [str(part) for part in first.get("loc", ()) if part not in ("body", "query", "path")]
    loc = ".".join(loc_parts)
    message = str(first.get("msg", "is invalid"))
    if message.startswith("Value error, "):
        message = message[len("Value error, ") :]
    return f"{loc}: {message}" if loc else message


def create_app(sqlite_path: str | None = None, dist_dir: Path | None = None) -> FastAPI:
    engine = make_engine(sqlite_path)
    migrate(engine)
    web = dist_dir or DIST

    app = FastAPI(title="Customer feedback inbox")
    app.state.engine = engine
    app.state.sessionmaker = make_sessionmaker(engine)

    @app.exception_handler(StarletteHTTPException)
    async def http_error(request: Request, exc: StarletteHTTPException) -> JSONResponse:
        detail = exc.detail if isinstance(exc.detail, str) else "Request failed"
        if exc.status_code == 404 and detail == "Not Found":
            detail = f"Not found: {request.url.path}"
        return JSONResponse({"error": detail}, status_code=exc.status_code, headers=exc.headers)

    @app.exception_handler(RequestValidationError)
    async def validation_error(request: Request, exc: RequestValidationError) -> JSONResponse:
        return JSONResponse({"error": _validation_message(exc)}, status_code=400)

    @app.get("/", include_in_schema=False)
    async def root() -> RedirectResponse:
        return RedirectResponse("/ui/", status_code=302)

    app.include_router(topics.router)
    app.include_router(feedback.router)

    @app.get("/ui", include_in_schema=False)
    async def ui_root() -> RedirectResponse:
        return RedirectResponse("/ui/", status_code=302)

    @app.get("/ui/{path:path}", include_in_schema=False)
    async def ui(path: str) -> Response:
        base = web.resolve()
        index = base / "index.html"
        if path:
            target = (base / path).resolve()
            if target.is_relative_to(base) and target.is_file():
                return FileResponse(target)
            if "." in Path(path).name:
                return JSONResponse({"error": f"Not found: /ui/{path}"}, status_code=404)
        if index.is_file():
            return FileResponse(index, headers={"Cache-Control": "no-cache"})
        return JSONResponse({"error": "The UI has not been built; run npm run build"}, status_code=404)

    return app
