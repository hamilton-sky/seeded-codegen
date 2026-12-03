"""Serves the built UI (dist/web) under /ui."""

from __future__ import annotations

from pathlib import Path

from fastapi import FastAPI
from fastapi.responses import FileResponse, JSONResponse, Response

DIST = Path(__file__).resolve().parent.parent / "dist" / "web"


def mount_ui(app: FastAPI, dist: Path = DIST) -> None:
    def index() -> Response:
        page = dist / "index.html"
        if not page.is_file():
            return JSONResponse({"error": "the UI has not been built (run npm run build)"}, status_code=404)
        return FileResponse(page, media_type="text/html", headers={"Cache-Control": "no-cache"})

    @app.get("/ui", include_in_schema=False)
    def ui_root() -> Response:
        return index()

    @app.get("/ui/{path:path}", include_in_schema=False)
    def ui(path: str) -> Response:
        if path:
            root = dist.resolve()
            target = (dist / path).resolve()
            if target.is_relative_to(root) and target.is_file():
                return FileResponse(target)
            if "." in path.rsplit("/", 1)[-1]:
                return JSONResponse({"error": "not found"}, status_code=404)
        return index()
