"""Serves the built UI in dist/web/ under /ui/."""

from __future__ import annotations

from pathlib import Path

from fastapi import APIRouter
from fastapi.responses import FileResponse, RedirectResponse, Response

from server.errors import not_found

DIST = Path(__file__).resolve().parent.parent / "dist" / "web"

router = APIRouter()


def _index() -> Response:
    index = DIST / "index.html"
    if not index.is_file():
        raise not_found("The UI has not been built; run npm run build")
    return FileResponse(index, headers={"Cache-Control": "no-cache"})


@router.get("/ui", include_in_schema=False)
def ui_root_redirect() -> Response:
    return RedirectResponse("/ui/")


@router.get("/ui/", include_in_schema=False)
def ui_root() -> Response:
    return _index()


@router.get("/ui/{path:path}", include_in_schema=False)
def ui_file(path: str) -> Response:
    root = DIST.resolve()
    target = (DIST / path).resolve()
    if target.is_relative_to(root) and target.is_file():
        return FileResponse(target)
    if "." not in path.rsplit("/", 1)[-1]:
        return _index()
    raise not_found(f"No file {path}")
