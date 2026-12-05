"""Serves the built UI (dist/web) under /ui/."""

from pathlib import Path

from fastapi import FastAPI
from fastapi.responses import FileResponse, RedirectResponse, Response

from server.errors import ApiError

DIST = Path(__file__).resolve().parent.parent / "dist" / "web"


def _index() -> Response:
    index = DIST / "index.html"
    if not index.is_file():
        raise ApiError(404, "the UI is not built; run npm run build")
    return FileResponse(index)


def register_ui(app: FastAPI) -> None:
    @app.get("/ui", include_in_schema=False)
    def ui_redirect() -> RedirectResponse:
        return RedirectResponse("/ui/", status_code=307)

    @app.get("/ui/", include_in_schema=False)
    def ui_index() -> Response:
        return _index()

    @app.get("/ui/{asset_path:path}", include_in_schema=False)
    def ui_asset(asset_path: str) -> Response:
        root = DIST.resolve()
        target = (root / asset_path).resolve()
        if asset_path and root in target.parents and target.is_file():
            return FileResponse(target)
        if Path(asset_path).suffix:
            raise ApiError(404, f"no such file: {asset_path}")
        # Client routes such as /ui/feedback/<id> are answered by the app itself.
        return _index()
