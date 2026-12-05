"""The FastAPI app: the redirect at /, the two resources, the UI under /ui/, and JSON errors."""

from pathlib import Path

from fastapi import FastAPI
from fastapi.responses import FileResponse, RedirectResponse

from server import handlings, samples
from server.db import Database
from server.errors import ApiError, install_error_handlers

ROOT = Path(__file__).resolve().parent.parent
WEB_ROOT = ROOT / "dist" / "web"


def serve_ui(ui_path: str) -> FileResponse:
    """A built file under dist/web/, or index.html for a client route without an extension."""
    if ui_path:
        root = WEB_ROOT.resolve()
        candidate = (WEB_ROOT / ui_path).resolve()
        if candidate.is_file() and root in candidate.parents:
            return FileResponse(candidate)
        if Path(ui_path).suffix:
            raise ApiError(404, f"no file {ui_path} under /ui/")
    index = WEB_ROOT / "index.html"
    if not index.is_file():
        raise ApiError(404, "the UI is not built; run npm run build")
    return FileResponse(index)


def create_app(db: Database) -> FastAPI:
    app = FastAPI(title="Sample register")
    app.state.db = db
    install_error_handlers(app)

    app.include_router(samples.router, prefix="/samples")
    app.include_router(handlings.router, prefix="/handlings")

    @app.get("/", include_in_schema=False)
    def root() -> RedirectResponse:
        return RedirectResponse("/ui/")

    @app.get("/ui", include_in_schema=False)
    def ui_root() -> RedirectResponse:
        return RedirectResponse("/ui/")

    @app.get("/ui/{ui_path:path}", include_in_schema=False)
    def ui(ui_path: str) -> FileResponse:
        return serve_ui(ui_path)

    return app
