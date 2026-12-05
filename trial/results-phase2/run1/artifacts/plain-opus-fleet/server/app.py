from pathlib import Path

from fastapi import FastAPI, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import FileResponse, JSONResponse, RedirectResponse, Response
from sqlalchemy import Engine
from starlette.exceptions import HTTPException as StarletteHTTPException

from server import readings, vans

DIST = Path(__file__).resolve().parent.parent / "dist" / "web"


def create_app(engine: Engine, dist: Path = DIST) -> FastAPI:
    app = FastAPI(title="Fleet mileage log", docs_url=None, redoc_url=None, openapi_url=None)
    app.state.engine = engine

    @app.exception_handler(StarletteHTTPException)
    async def http_error(_: Request, exc: StarletteHTTPException) -> JSONResponse:
        message = exc.detail if isinstance(exc.detail, str) else "request failed"
        if exc.status_code == 404 and message == "Not Found":
            message = "not found"
        return JSONResponse({"error": message}, status_code=exc.status_code)

    @app.exception_handler(RequestValidationError)
    async def validation_error(_: Request, exc: RequestValidationError) -> JSONResponse:
        errors = exc.errors()
        message = "invalid input"
        if errors:
            first = errors[0]
            loc = [str(p) for p in first.get("loc", ()) if p not in ("body", "query", "path")]
            msg = str(first.get("msg", "invalid input"))
            if first.get("type") == "json_invalid":
                msg = "the body is not valid JSON"
            message = f"{'.'.join(loc)}: {msg}" if loc else msg
        return JSONResponse({"error": message}, status_code=400)

    app.include_router(vans.router, prefix="/vans")
    app.include_router(readings.router, prefix="/readings")

    @app.get("/", include_in_schema=False)
    async def root() -> RedirectResponse:
        return RedirectResponse("/ui/")

    @app.get("/ui", include_in_schema=False)
    async def ui_root() -> RedirectResponse:
        return RedirectResponse("/ui/")

    @app.get("/ui/{path:path}", include_in_schema=False)
    async def ui(path: str) -> Response:
        base = dist.resolve()
        index = base / "index.html"
        if path:
            target = (base / path).resolve()
            if target.is_relative_to(base) and target.is_file():
                return FileResponse(target)
            if "." in path.rsplit("/", 1)[-1]:
                raise HTTPException(404, "not found")
        if not index.is_file():
            raise HTTPException(404, "the UI is not built: run npm run build")
        return FileResponse(index, headers={"Cache-Control": "no-cache"})

    return app
