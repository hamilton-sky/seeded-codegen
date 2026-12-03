from __future__ import annotations

from pathlib import Path

from fastapi import FastAPI
from fastapi.responses import FileResponse, Response

from server.errors import NotFound


def mount_ui(app: FastAPI, dist: Path) -> None:
    """Serve the built UI under /ui/: real files as they are, index.html for client routes."""
    root = dist.resolve()
    index = root / "index.html"

    @app.get("/ui", include_in_schema=False)
    @app.get("/ui/{path:path}", include_in_schema=False)
    def serve_ui(path: str = "") -> Response:
        if not index.is_file():
            raise NotFound("the UI is not built; run npm run build")
        target = (root / path).resolve()
        if path and target.is_file() and root in target.parents:
            return FileResponse(target)
        if Path(path).suffix:
            raise NotFound("no such file")
        return FileResponse(index)
