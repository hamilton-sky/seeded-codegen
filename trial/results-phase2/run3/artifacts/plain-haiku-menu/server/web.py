from pathlib import Path

from fastapi import FastAPI
from fastapi.responses import FileResponse, RedirectResponse

from server.db import ROOT
from server.errors import ApiError

DIST = ROOT / "dist" / "web"


def mount_ui(app: FastAPI) -> None:
    """`/` redirects to `/ui/`; `/ui/...` serves the built React app."""

    @app.get("/", include_in_schema=False)
    def root() -> RedirectResponse:
        return RedirectResponse("/ui/")

    @app.get("/ui", include_in_schema=False)
    @app.get("/ui/{rest:path}", include_in_schema=False)
    def ui(rest: str = "") -> FileResponse:
        if rest:
            candidate = (DIST / rest).resolve()
            if candidate.is_file() and DIST.resolve() in candidate.parents:
                return FileResponse(candidate)
            if Path(rest).suffix:
                raise ApiError(404, "file not found")
        index = DIST / "index.html"
        if not index.is_file():
            raise ApiError(404, "the UI is not built; run npm run build")
        return FileResponse(index)
