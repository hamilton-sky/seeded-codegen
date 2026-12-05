"""Serves the built UI (dist/web) under /ui/. Client routes fall back to index.html."""

from pathlib import Path

from fastapi import FastAPI
from fastapi.responses import FileResponse, Response

from server.domain import ApiError

ROOT = Path(__file__).resolve().parent.parent
DIST = ROOT / "dist" / "web"


def register_ui(app: FastAPI, dist: Path = DIST) -> None:
    root = dist.resolve()
    index = root / "index.html"

    @app.get("/ui", include_in_schema=False)
    @app.get("/ui/{path:path}", include_in_schema=False)
    def serve_ui(path: str = "") -> Response:
        if path:
            candidate = (root / path).resolve()
            if root in candidate.parents and candidate.is_file():
                return FileResponse(candidate)
            if Path(path).suffix:
                raise ApiError(404, "not found")
        if not index.is_file():
            raise ApiError(404, "the UI is not built; run npm run build")
        return FileResponse(index)
