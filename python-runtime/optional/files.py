"""
Uploaded files: ``POST /files`` (multipart, the file under ``file``), ``GET /files/{id}`` (the bytes, with their type and
a Content-Disposition) and ``GET /files/{id}/info`` (the metadata). Copied as is into a generated Python app
(server/files.py) only when the spec has a ``file`` or ``image`` field: the counterpart of the TypeScript app's
src/server/files.ts, with the same checks and messages.

A field holds the id of an upload. The id is a random UUID, so the bytes need no permission of their own: whoever has
the id may read the file. Uploads are checked twice: here, against what any field of the app takes (the type from the
bytes, never from the name; the largest size), and when a row names one, against that field's own ``accept`` and
``maxBytes`` (``accepts``, ``too_big``).

Storage is a ``FileStore``. ``DiskStore`` (the default) keeps ``<id>`` (the bytes) and ``<id>.json`` (the metadata) under
``FILES_DIR``; unset, beside the database (``<SQLITE_PATH>-files``), or in a temporary folder for an in-memory one. A
store for S3 or another bucket implements the same methods and is passed to ``use_file_store``; ``describe`` is
synchronous because the model checks that use it run inside the request's validation, so such a store answers it from a
local index.

Orphans: an upload no row names stays in the store, and deleting a row never deletes its file (another row may name it).
``FileStore.list`` and ``remove`` let an operator sweep the ones older than a day that nothing refers to.
"""

import json
import math
import os
import re
import tempfile
import urllib.parse
import uuid
from collections.abc import Callable, Iterable
from datetime import UTC, datetime
from pathlib import Path
from typing import Any, Protocol

from fastapi import APIRouter, Request
from fastapi.responses import FileResponse, JSONResponse, Response

from server.http import HttpError

_ID = re.compile(r"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}")

#: The types whose content type is trusted for what it says: plain text and CSV, when the bytes are text.
_TEXT_TYPES = ("text/plain", "text/csv")


class FileStore(Protocol):
    """Where uploads live. The seam for S3: implement these and pass the store to ``use_file_store``."""

    def put(self, meta: dict[str, Any], data: bytes) -> None: ...

    def describe(self, file_id: str) -> dict[str, Any] | None:
        """The metadata of an upload (id, name, size, contentType, createdAt), or None when there is none."""
        ...

    def path(self, file_id: str) -> Path | None:
        """Where the bytes are on disk, or None when there are none (a remote store streams them another way)."""
        ...

    def list(self) -> list[dict[str, Any]]: ...

    def remove(self, file_id: str) -> None: ...


class DiskStore:
    """Files on local disk: ``<dir>/<id>`` and ``<dir>/<id>.json``, each written to a temporary name and renamed."""

    def __init__(self, directory: Path) -> None:
        self.directory = directory
        directory.mkdir(parents=True, exist_ok=True)

    def put(self, meta: dict[str, Any], data: bytes) -> None:
        base = self.directory / str(meta["id"])
        part = base.with_name(base.name + ".part")
        part.write_bytes(data)
        part.replace(base)
        info = base.with_name(base.name + ".json.part")
        info.write_text(json.dumps(meta), encoding="utf-8")
        info.replace(base.with_name(base.name + ".json"))

    def describe(self, file_id: str) -> dict[str, Any] | None:
        if _ID.fullmatch(file_id) is None:
            return None
        try:
            found = json.loads((self.directory / f"{file_id}.json").read_text(encoding="utf-8"))
        except (OSError, ValueError):
            return None
        return found if isinstance(found, dict) else None

    def path(self, file_id: str) -> Path | None:
        if _ID.fullmatch(file_id) is None:
            return None
        target = self.directory / file_id
        return target if target.is_file() else None

    def list(self) -> list[dict[str, Any]]:
        found = (self.describe(p.name.removesuffix(".json")) for p in self.directory.glob("*.json"))
        return [meta for meta in found if meta is not None]

    def remove(self, file_id: str) -> None:
        if _ID.fullmatch(file_id) is None:
            return
        (self.directory / file_id).unlink(missing_ok=True)
        (self.directory / f"{file_id}.json").unlink(missing_ok=True)


_store: FileStore | None = None


def use_file_store(store: FileStore) -> None:
    """Uses ``store`` for every upload and download from now on (a test, or a store for another backend)."""
    global _store
    _store = store


def file_store() -> FileStore:
    """The store ``use_file_store`` set, else a DiskStore in FILES_DIR (see the module's docstring for the default)."""
    global _store
    if _store is None:
        configured = os.environ.get("FILES_DIR")
        database = os.environ.get("SQLITE_PATH")
        if configured:
            where = Path(configured)
        elif database:
            where = Path(database + "-files")
        else:
            where = Path(tempfile.mkdtemp(prefix="app-files-"))
        _store = DiskStore(where)
    return _store


def describe(file_id: str) -> dict[str, Any] | None:
    """The metadata of an upload, or None."""
    return file_store().describe(file_id)


# ---------- what a file is: its type from its bytes ----------


def sniff(data: bytes) -> str | None:
    """The types whose bytes can be told: png, jpeg, gif, webp and pdf."""
    if data.startswith(b"\x89PNG\r\n\x1a\n"):
        return "image/png"
    if data.startswith(b"\xff\xd8\xff"):
        return "image/jpeg"
    if data.startswith((b"GIF87a", b"GIF89a")):
        return "image/gif"
    if data.startswith(b"RIFF") and data[8:12] == b"WEBP":
        return "image/webp"
    if data.startswith(b"%PDF-"):
        return "application/pdf"
    return None


def _in(accept: Iterable[str], content_type: str) -> bool:
    return any(a == content_type or (a.endswith("/*") and content_type.startswith(a[:-1])) for a in accept)


def _type_of(data: bytes, sent: str, takes: Iterable[str]) -> str | None:
    """The type of an upload: its bytes' own, else the type it was sent as when that is text (and the bytes are) or something this app takes by name. None when the bytes contradict the type."""
    found = sniff(data)
    if found is not None:
        return found
    declared = sent.split(";")[0].strip().lower()
    if declared in ("", "application/octet-stream"):
        return "application/octet-stream"
    # A picture or a PDF that the bytes do not show is not one.
    if declared.startswith("image/") or declared == "application/pdf":
        return None
    if declared in _TEXT_TYPES:
        return None if b"\0" in data[:8192] else declared
    return declared if _in(takes, declared) else None


def accepts(accept: list[str], file_id: str) -> bool:
    """Whether the upload's type is one of ``accept``: an exact type or a family (``image/*``)."""
    meta = describe(file_id)
    return meta is not None and _in(accept, str(meta.get("contentType")))


def too_big(limit: int, file_id: str) -> bool:
    """Whether the upload is larger than ``limit`` bytes."""
    meta = describe(file_id)
    return meta is not None and int(meta.get("size", 0)) > limit


def files_in(ws: str, names: dict[str, str], values: dict[str, Any]) -> None:
    """
    With workspaces: each upload a body names must have been made in workspace ``ws``, else the same 400 as for an id
    that was never uploaded (an id from another workspace is not told apart from a made-up one). ``names`` maps each
    file field's column to its "no such file" message; ``values`` is the row about to be written.
    """
    for column, message in names.items():
        file_id = values.get(column)
        if not isinstance(file_id, str):
            continue
        meta = describe(file_id)
        if meta is None or meta.get("workspaceId") != ws:
            raise HttpError(400, message, _field_of(column))


def _field_of(column: str) -> str:
    """``cover_image`` -> ``coverImage``: the generator's column names are the field names in snake case."""
    return re.sub(r"_([a-z0-9])", lambda m: m.group(1).upper(), column)


def megabytes(size: int) -> str:
    """``10 MB``, ``1.5 MB``, ``300 KB``: sizes in the messages, as the TypeScript app writes them."""
    if size >= 1048576:
        value = math.floor(size / 1048576 * 10 + 0.5) / 10
        return f"{int(value) if value == int(value) else value} MB"
    return f"{max(1, math.floor(size / 1024 + 0.5))} KB"


def _clean_name(raw: str) -> str:
    """The name as stored: no folders, no control characters, at most 200 characters."""
    base = re.split(r"[\\/]", raw)[-1]
    name = re.sub(r"[\x00-\x1f\x7f]", "", base).strip()[:200]
    return name or "file"


# ---------- the multipart body ----------


def _parts(body: bytes, boundary: bytes) -> dict[str, tuple[str, str, bytes]]:
    """The parts of a multipart/form-data body by name: ``(file name, content type, bytes)``; a field with no file has an empty file name."""
    found: dict[str, tuple[str, str, bytes]] = {}
    delimiter = b"--" + boundary
    for chunk in body.split(delimiter)[1:]:
        if chunk.startswith(b"--"):
            break
        head, separator, data = chunk.lstrip(b"\r\n").partition(b"\r\n\r\n")
        if not separator:
            continue
        data = data.removesuffix(b"\r\n")
        headers = {k.strip().lower(): v.strip() for k, _, v in (line.partition(":") for line in head.decode("utf-8", "replace").split("\r\n"))}
        disposition = headers.get("content-disposition", "")
        name = re.search(r'\bname="([^"]*)"', disposition)
        file_name = re.search(r'\bfilename="([^"]*)"', disposition)
        if name is not None and name.group(1) not in found:
            found[name.group(1)] = (file_name.group(1) if file_name else "", headers.get("content-type", ""), data)
    return found


async def _read_body(request: Request, limit: int) -> tuple[bytes, bool]:
    """The request body, at most ``limit`` bytes of it kept: the rest is read and dropped, so the client can still be answered."""
    kept: list[bytes] = []
    size = 0
    async for chunk in request.stream():
        size += len(chunk)
        if size <= limit:
            kept.append(chunk)
        elif size > limit + 64 * 1048576:
            break
    return b"".join(kept), size > limit


def _disposition(meta: dict[str, Any]) -> str:
    """``Content-Disposition`` for a download: images and PDFs open in the page, anything else is saved."""
    content_type = str(meta["contentType"])
    inline = content_type.startswith("image/") or content_type == "application/pdf"
    name = str(meta["name"])
    fallback = re.sub(r'[^\x20-\x7e]|["\\;]', "_", name)
    encoded = urllib.parse.quote(name, safe="!#$&+-.^_`|~")
    return f"{'inline' if inline else 'attachment'}; filename=\"{fallback}\"; filename*=UTF-8''{encoded}"


def files_router(accept: list[str], max_bytes: int, workspace: Callable[[Request], str] | None = None) -> APIRouter:
    """
    The routes of /files. ``accept``: the types any field of the app takes; ``max_bytes``: the largest file any field
    takes. With workspaces, ``workspace`` is the caller's open workspace (a 401 or 403 when there is none): an upload is
    kept in it, and only it may read the upload.
    """
    routes = APIRouter()

    def visible(request: Request, file_id: str) -> dict[str, Any] | None:
        """The upload ``file_id``, or None: none, or (with workspaces) one made in another workspace."""
        ws = workspace(request) if workspace is not None else None
        meta = describe(file_id)
        return meta if meta is not None and (ws is None or meta.get("workspaceId") == ws) else None
    limit = max_bytes + 4096  # the multipart envelope is a little larger than the file

    @routes.post("/files")
    async def upload(request: Request) -> JSONResponse:
        """POST /files: 201 and the upload's id, name, size and type."""
        ws = workspace(request) if workspace is not None else None
        content_type = request.headers.get("content-type", "")
        boundary = re.search(r'boundary=(?:"([^"]+)"|([^;\s]+))', content_type, re.IGNORECASE)
        if re.match(r"multipart/form-data\s*;", content_type, re.IGNORECASE) is None or boundary is None:
            raise HttpError(400, "Send the file as multipart/form-data, in a part named file", "file")
        raw, too_large = await _read_body(request, limit)
        if too_large:
            raise HttpError(413, f"The file can be at most {megabytes(max_bytes)}", "file")
        part = _parts(raw, (boundary.group(1) or boundary.group(2)).encode("utf-8")).get("file")
        if part is None or part[0] == "":
            raise HttpError(400, "Choose a file to upload", "file")
        name, sent, data = part
        if len(data) == 0:
            raise HttpError(400, "The file is empty", "file")
        if len(data) > max_bytes:
            raise HttpError(413, f"The file can be at most {megabytes(max_bytes)}", "file")
        found = _type_of(data, sent, accept)
        if found is None:
            raise HttpError(400, "The file is not what its type says it is", "file")
        if not _in(accept, found):
            raise HttpError(400, f"This app does not take {found} files", "file")
        meta: dict[str, Any] = {
            "id": str(uuid.uuid4()),
            "name": _clean_name(name),
            "size": len(data),
            "contentType": found,
            "createdAt": datetime.now(UTC).isoformat(),
            **({} if ws is None else {"workspaceId": ws}),
        }
        file_store().put(meta, data)
        return JSONResponse({k: meta[k] for k in ("id", "name", "size", "contentType")}, status_code=201)

    @routes.get("/files/{file_id}/info")
    def info(request: Request, file_id: str) -> JSONResponse:
        """GET /files/:id/info: the upload's id, name, size and type, or 404."""
        meta = visible(request, file_id)
        if meta is None:
            raise HttpError(404, "File not found")
        return JSONResponse({k: meta[k] for k in ("id", "name", "size", "contentType")})

    @routes.api_route("/files/{file_id}", methods=["GET", "HEAD"])
    def download(request: Request, file_id: str) -> Response:
        """GET /files/:id: the bytes, with their type and a Content-Disposition naming the file."""
        meta = visible(request, file_id)
        target = file_store().path(file_id) if meta is not None else None
        if meta is None or target is None:
            raise HttpError(404, "File not found")
        content_type = str(meta["contentType"])
        headers = {
            "Content-Disposition": _disposition(meta),
            "X-Content-Type-Options": "nosniff",
            # The id never names other bytes, so a browser may keep them.
            "Cache-Control": "private, max-age=31536000, immutable",
        }
        if not (content_type.startswith("image/") or content_type == "application/pdf"):
            headers["Content-Security-Policy"] = "default-src 'none'; sandbox"
        return FileResponse(target, media_type=content_type, headers=headers)

    return routes
