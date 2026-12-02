"""
The UI on the app's port: ``/ui`` serves the vite build (dist/web). Copied into every ``--ui`` app as server/web.py,
the counterpart of the TypeScript app's src/server/web.ts.

Any caller reaches it, so it never builds a filesystem path from the URL: the files it may send are listed from
dist/web itself, and the URL only picks one of them by name. A name that is not on the list (a missing asset, a path
with ``..`` in it, encoded or not) finds nothing. A GET (or HEAD) that names no file and has no extension is a client
route and gets index.html; anything else, and everything when the UI is not built, is the app's JSON 404.
"""

import os
import posixpath
from pathlib import Path

from fastapi import APIRouter
from fastapi.responses import FileResponse

from server.http import HttpError

#: dist/web of the app: this file is server/web.py.
WEB_DIR = Path(__file__).resolve().parent.parent / "dist" / "web"


def built_files(root: Path) -> dict[str, Path]:
    """
    Every file under ``root`` by its ``/``-separated path relative to it; empty when ``root`` does not exist. Dot files
    are left out, as express.static leaves them out by default.
    """
    files: dict[str, Path] = {}
    for directory, folders, names in os.walk(root):
        folders[:] = [f for f in folders if not f.startswith(".")]
        for name in names:
            if name.startswith("."):
                continue
            full = Path(directory) / name
            files[full.relative_to(root).as_posix()] = full
    return files


def pick(name: str, root: Path) -> Path:
    """
    The built file the URL path ``name`` (below /ui/) names, else index.html for a client route (a name without an
    extension); a 404 otherwise, and always when the UI is not built.
    """
    files = built_files(root)
    found = files.get(name or "index.html")
    if found is None and posixpath.splitext(name)[1] == "":
        found = files.get("index.html")
    if found is None:
        raise HttpError(404, "not found")
    return found


def router(root: Path = WEB_DIR) -> APIRouter:
    """GET and HEAD under /ui: a built file, or index.html for a client route. Any other method is the JSON 404."""
    routes = APIRouter()

    def index() -> FileResponse:
        return FileResponse(pick("", root))

    def page(rest: str) -> FileResponse:
        return FileResponse(pick(rest, root))

    # The body reader drops one trailing slash, so /ui/ arrives as /ui.
    routes.add_api_route("/ui", index, methods=["GET", "HEAD"])
    routes.add_api_route("/ui/{rest:path}", page, methods=["GET", "HEAD"])
    return routes
