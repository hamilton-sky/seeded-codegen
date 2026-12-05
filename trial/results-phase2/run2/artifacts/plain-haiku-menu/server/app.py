"""The FastAPI app: the API routers, JSON errors, the redirect to /ui/ and the built UI."""

from pathlib import Path

from fastapi import FastAPI, HTTPException, Request, Response
from fastapi.responses import FileResponse, JSONResponse, RedirectResponse
from sqlalchemy import Engine
from starlette.exceptions import HTTPException as StarletteHTTPException

from server.routers import dish_lines_router, dishes_router, ingredients_router

DIST = Path(__file__).resolve().parent.parent / "dist" / "web"


def serve_ui(full_path: str) -> Response:
    if full_path:
        target = (DIST / full_path).resolve()
        if target.is_file() and target.is_relative_to(DIST.resolve()):
            return FileResponse(target)
        if "." in Path(full_path).name:
            raise HTTPException(404, "no such file")
    index = DIST / "index.html"
    if not index.is_file():
        raise HTTPException(404, "the UI is not built; run npm run build")
    return FileResponse(index)


def create_app(engine: Engine) -> FastAPI:
    app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)
    app.state.engine = engine
    app.include_router(ingredients_router)
    app.include_router(dishes_router)
    app.include_router(dish_lines_router)

    @app.exception_handler(StarletteHTTPException)
    async def _http_error(request: Request, exc: StarletteHTTPException) -> JSONResponse:
        return JSONResponse({"error": str(exc.detail)}, status_code=exc.status_code)

    @app.get("/", include_in_schema=False)
    def root() -> RedirectResponse:
        return RedirectResponse("/ui/")

    @app.get("/ui", include_in_schema=False)
    def ui_root() -> Response:
        return serve_ui("")

    @app.get("/ui/{full_path:path}", include_in_schema=False)
    def ui(full_path: str) -> Response:
        return serve_ui(full_path)

    @app.api_route(
        "/{full_path:path}",
        methods=["GET", "POST", "PUT", "PATCH", "DELETE"],
        include_in_schema=False,
    )
    def not_found(full_path: str) -> Response:
        raise HTTPException(404, "no such route")

    return app
