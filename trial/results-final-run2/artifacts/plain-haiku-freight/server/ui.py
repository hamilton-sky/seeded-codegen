"""Serves the built UI (dist/web) under /ui/, and / redirects there."""

from pathlib import Path

from fastapi import FastAPI
from fastapi.responses import FileResponse, JSONResponse, RedirectResponse, Response

from server.db import ROOT
from server.errors import ApiError

DIST = ROOT / "dist" / "web"


def install_ui(app: FastAPI) -> None:
    @app.get("/", include_in_schema=False)
    def root() -> RedirectResponse:
        return RedirectResponse("/ui/", status_code=307)

    @app.get("/ui", include_in_schema=False)
    @app.get("/ui/{ui_path:path}", include_in_schema=False)
    def ui(ui_path: str = "") -> Response:
        root_dir = DIST.resolve()
        if ui_path:
            candidate = (root_dir / ui_path).resolve()
            if candidate.is_file() and candidate.is_relative_to(root_dir):
                return FileResponse(candidate)
            if Path(ui_path).suffix:
                raise ApiError(404, "Not found")
        index = root_dir / "index.html"
        if not index.is_file():
            return JSONResponse({"error": "The UI is not built: run npm run build"}, status_code=503)
        return FileResponse(index)
