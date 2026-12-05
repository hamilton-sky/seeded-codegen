from pathlib import Path

from fastapi import APIRouter
from fastapi.responses import FileResponse, RedirectResponse, Response

from server.errors import not_found

ROOT = Path(__file__).resolve().parent.parent
DIST = ROOT / "dist" / "web"

router = APIRouter()


@router.get("/ui", include_in_schema=False)
def ui_without_slash() -> RedirectResponse:
    return RedirectResponse("/ui/")


@router.get("/ui/{asset:path}", include_in_schema=False)
def serve_ui(asset: str) -> Response:
    """The built UI: the file at the path, else index.html for a page path (no extension)."""
    index = DIST / "index.html"
    if not index.is_file():
        raise not_found("the UI is not built; run npm run build")
    root = DIST.resolve()
    target = (root / asset).resolve()
    if asset and target.is_file() and target.is_relative_to(root):
        return FileResponse(target)
    if Path(asset).suffix:
        raise not_found("no such file")
    return FileResponse(index)
