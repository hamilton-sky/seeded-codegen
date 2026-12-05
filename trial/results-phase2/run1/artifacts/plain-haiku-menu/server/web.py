from pathlib import Path

from fastapi import APIRouter
from fastapi.responses import FileResponse
from starlette.responses import Response

from .db import ROOT
from .errors import ApiError

DIST = ROOT / "dist" / "web"
router = APIRouter()


@router.get("/ui", include_in_schema=False)
@router.get("/ui/{path:path}", include_in_schema=False)
def serve_ui(path: str = "") -> Response:
    """Serve the built UI under /ui/. Files as they are; index.html for other paths without an extension."""
    root = DIST.resolve()
    if path:
        candidate = (root / path).resolve()
        if candidate.is_relative_to(root) and candidate.is_file():
            return FileResponse(candidate)
        if Path(path).suffix:
            raise ApiError(404, "Not found")
    index = root / "index.html"
    if not index.is_file():
        raise ApiError(404, "The UI has not been built (run npm run build)")
    return FileResponse(index)
