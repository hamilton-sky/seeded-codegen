"""Serves the built UI (dist/web) under /ui/, with index.html for client-side routes."""

from pathlib import Path

from fastapi import APIRouter
from fastapi.responses import FileResponse, Response

from server.errors import ApiError

ROOT = Path(__file__).resolve().parent.parent
WEB_DIR = ROOT / "dist" / "web"

router = APIRouter()


def _index() -> Response:
    index = WEB_DIR / "index.html"
    if not index.is_file():
        raise ApiError(404, "the UI is not built yet: run npm run build")
    return FileResponse(index, media_type="text/html")


@router.get("/ui", include_in_schema=False)
def ui_root() -> Response:
    return _index()


@router.get("/ui/{path:path}", include_in_schema=False)
def ui_path(path: str) -> Response:
    base = WEB_DIR.resolve()
    target = (base / path).resolve()
    if path and target.is_file() and base in target.parents:
        return FileResponse(target)
    if Path(path).suffix:
        raise ApiError(404, "no such file")
    return _index()
