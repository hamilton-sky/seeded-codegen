from pathlib import Path

from fastapi import FastAPI
from fastapi.responses import FileResponse, JSONResponse, RedirectResponse, Response
from sqlalchemy import Engine

from server.db import make_engine, migrate
from server.errors import install_error_handlers
from server.routers import feedback, topics

DIST = Path(__file__).resolve().parent.parent / "dist" / "web"


def create_app(engine: Engine | None = None, dist: Path = DIST) -> FastAPI:
    if engine is None:
        engine = make_engine(None)
        migrate(engine)
    app = FastAPI(
        title="Customer feedback inbox",
        telemetry={"tracing": False, "metrics": False, "logs": False},
    )
    app.state.engine = engine
    install_error_handlers(app)

    @app.get("/", include_in_schema=False)
    async def root() -> RedirectResponse:
        return RedirectResponse("/ui/", status_code=307)

    app.include_router(topics.router, prefix="/topics", tags=["topics"])
    app.include_router(feedback.router, prefix="/feedback", tags=["feedback"])

    root_dir = dist.resolve()

    @app.get("/ui", include_in_schema=False)
    async def ui_root() -> RedirectResponse:
        return RedirectResponse("/ui/", status_code=307)

    @app.get("/ui/{path:path}", include_in_schema=False)
    async def ui(path: str) -> Response:
        index = root_dir / "index.html"
        if path:
            target = (root_dir / path).resolve()
            if target.is_relative_to(root_dir) and target.is_file():
                return FileResponse(target)
            if "." in path.rsplit("/", 1)[-1]:
                return JSONResponse({"error": "Not found"}, status_code=404)
        if index.is_file():
            return FileResponse(index, headers={"Cache-Control": "no-cache"})
        return JSONResponse({"error": "The UI has not been built; run npm run build"}, status_code=404)

    return app
