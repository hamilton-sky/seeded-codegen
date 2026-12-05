from __future__ import annotations

from pathlib import Path

from fastapi import FastAPI
from fastapi.responses import FileResponse, RedirectResponse, Response

from .errors import ApiError

DIST = Path(__file__).resolve().parent.parent / "dist" / "web"


def add_ui_routes(app: FastAPI) -> None:
    """Serve the built UI from dist/web under /ui/, with index.html for client routes."""

    @app.get("/ui", include_in_schema=False)
    def ui_root() -> RedirectResponse:
        return RedirectResponse("/ui/")

    @app.get("/ui/{rest:path}", include_in_schema=False)
    def ui_file(rest: str) -> Response:
        base = DIST.resolve()
        candidate = (base / rest).resolve()
        if rest and candidate.is_file() and base in candidate.parents:
            return FileResponse(candidate)
        if Path(rest).suffix:
            raise ApiError(404, "no such file")
        index = base / "index.html"
        if not index.is_file():
            raise ApiError(404, "the UI is not built; run npm run build")
        return FileResponse(index)
