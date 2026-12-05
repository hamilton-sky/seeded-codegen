"""The app's HTTP edge: every error leaves as JSON ``{"error": "<message>"}``, plus ``"field": "<name>"`` when the message
is about one field of the body (so a form can show it beside its control).

Copied as is into every generated Python app (server/http.py), the counterpart of the TypeScript app's
src/server/http.ts. This is the first code a hostile request meets: the body is read here, before routing, the way
``express.json()`` reads it, and no stack trace, SQL or driver message ever goes into a response body.

It also holds the rules the generated models check a body with (``rule``, ``js_string`` ...): they write the zod
messages of the TypeScript app, word for word.
"""

import codecs
import json
import logging
import math
import re
import zlib
from collections.abc import Awaitable, Callable, MutableMapping
from datetime import datetime
from typing import Any, TypeIs
from urllib.parse import unquote

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse, Response
from pydantic import BaseModel, ValidationError
from pydantic_core import PydanticCustomError
from sqlalchemy import MetaData
from sqlalchemy.exc import IntegrityError
from starlette.exceptions import HTTPException as StarletteHTTPException

log = logging.getLogger("server")

Scope = MutableMapping[str, Any]
Message = MutableMapping[str, Any]
Receive = Callable[[], Awaitable[Message]]
Send = Callable[[Message], Awaitable[None]]
ASGIApp = Callable[[Scope, Receive, Send], Awaitable[None]]

#: express.json()'s default limit, in bytes, for the body as sent and as decompressed.
BODY_LIMIT = 102400

#: The key under the request's state where the parsed body is kept; absent when there was no JSON body.
BODY_KEY = "json_body"

#: The key where a ``text/csv`` body's bytes are kept (a CSV import), and the most such a body may hold: 10 MiB.
CSV_KEY = "csv_body"
CSV_LIMIT = 10 * 1024 * 1024

#: The largest integer a JavaScript number holds exactly (Number.MAX_SAFE_INTEGER).
MAX_SAFE_INTEGER = 9007199254740991

#: JavaScript's whitespace and line terminators: what String.prototype.trim() removes and what \s matches.
JS_SPACE = "\t\n\v\f\r                  　﻿"

#: The TypeScript app's email rule, /^[^\s@]+@[^\s@]+\.[^\s@]+$/, with JavaScript's \s spelled out.
EMAIL = re.compile(f"[^{re.escape(JS_SPACE)}@]+@[^{re.escape(JS_SPACE)}@]+\\.[^{re.escape(JS_SPACE)}@]+")

#: YYYY-MM-DD with ASCII digits only (JavaScript's \d).
DATE = re.compile(r"([0-9]{4})-([0-9]{2})-([0-9]{2})")


class HttpError(Exception):
    """An error whose message is safe to show the caller, with the HTTP status (400 to 599) to answer with."""

    def __init__(self, status: int, message: str, field: str | None = None) -> None:
        if isinstance(status, bool) or not isinstance(status, int) or status < 400 or status > 599:
            raise ValueError(f"HttpError status must be 400 to 599; got {status!r}")
        super().__init__(message)
        self.status = status
        self.message = message
        self.field = field

    def body(self) -> dict[str, str]:
        """The JSON answer: the message, and the field it is about when there is one."""
        return {"error": self.message} if self.field is None else {"error": self.message, "field": self.field}


class StartupError(Exception):
    """The app cannot start with what it was given (its environment): the message says what to change, and main prints it."""


# ---------- Rules: the zod checks of the TypeScript app, as functions the generated models call ----------


def rule(message: str, field: str | None = None) -> PydanticCustomError:
    """A failed rule, raised from a model's validator; ``validate`` answers 400 with ``message`` as it is and the ``field``."""
    return PydanticCustomError("rule", "{message}", {"message": message, "field": field})


def is_number(value: object) -> TypeIs[int | float]:
    """A JSON number as JavaScript reads one: an int or a finite float, never a bool."""
    if isinstance(value, bool):
        return False
    if isinstance(value, int):
        return True
    return isinstance(value, float) and math.isfinite(value)


def is_safe_integer(value: object) -> bool:
    """zod's ``.int()``: a whole number JavaScript holds exactly (Number.isSafeInteger)."""
    if isinstance(value, bool):
        return False
    if isinstance(value, int):
        return abs(value) <= MAX_SAFE_INTEGER
    return isinstance(value, float) and value.is_integer() and abs(value) <= MAX_SAFE_INTEGER


def js_length(value: str) -> int:
    """A string's length as JavaScript counts it: UTF-16 code units."""
    return len(value.encode("utf-16-le", "surrogatepass")) // 2


def js_blank(value: str) -> bool:
    """Whether ``value.trim() === ""`` in JavaScript."""
    return value.strip(JS_SPACE) == ""


def is_email(value: str) -> bool:
    """The TypeScript app's email rule; the whole string must match (JavaScript's ``$`` is the end)."""
    return EMAIL.fullmatch(value) is not None


def is_date(value: str) -> bool:
    """A calendar date written YYYY-MM-DD, year 0000 included, as the TypeScript app's check accepts."""
    m = DATE.fullmatch(value)
    if m is None:
        return False
    year, month, day = (int(g) for g in m.groups())
    if month < 1 or month > 12 or day < 1:
        return False
    leap = year % 4 == 0 and (year % 100 != 0 or year % 400 == 0)
    days = [31, 29 if leap else 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1]
    return day <= days


def whole(value: float) -> int | float:
    """A whole number as an ``int`` (JSON cannot tell 1.0 from 1), unless it is beyond what a double holds exactly."""
    return int(value) if isinstance(value, float) and abs(value) <= MAX_SAFE_INTEGER else value


def js_number(value: float) -> float | int:
    """A float written the way JavaScript writes it back: a whole number below 1e21 without ``.0``."""
    if value.is_integer() and abs(value) < 1e21:
        return int(value)
    return value


def iso_utc(value: datetime) -> str:
    """A stored timestamp (UTC) as JavaScript's toISOString() writes it: milliseconds and ``Z``."""
    return value.strftime("%Y-%m-%dT%H:%M:%S.") + f"{value.microsecond // 1000:03d}Z"


def body_object(body: object) -> dict[str, object]:
    """A request body as a plain object: an array, null or a scalar is a 400."""
    if not isinstance(body, dict):
        raise HttpError(400, "the body must be a JSON object")
    return body


def request_body(request: Request) -> dict[str, object]:
    """The request's JSON body as an object: no body, or a body without a JSON content type, is ``{}``."""
    state: dict[str, object] = request.scope.get("state", {})
    if BODY_KEY not in state:
        return {}
    return body_object(state[BODY_KEY])


def validate[M: BaseModel](model: type[M], request: Request) -> M:
    """Checks the request body with a generated model; the first failing rule's message becomes a 400."""
    return check_body(model, request_body(request))


def check_body[M: BaseModel](model: type[M], body: dict[str, object]) -> M:
    """Checks a body (the request's, or one line of a CSV import) with a generated model; the first failing rule's message becomes a 400."""
    try:
        return model.model_validate(body)
    except ValidationError as e:
        errors = e.errors()
        if not errors:
            raise HttpError(400, "the body is not valid") from None
        field = (errors[0].get("ctx") or {}).get("field")
        raise HttpError(400, str(errors[0]["msg"]), field if isinstance(field, str) else None) from None


def sentence(name: str) -> str:
    """``bump-up`` or ``bumpUp`` as a label: ``Bump up``."""
    words = re.sub(r"(?<=.)([A-Z])", r" \1", name.replace("-", " ")).lower()
    return words[:1].upper() + words[1:]


def integer_input(request: Request, key: str) -> int | float:
    """A counter's input: ``body[key]`` must be a whole number (Number.isInteger), else a 400."""
    value = request_body(request).get(key)
    if isinstance(value, bool) or not isinstance(value, (int, float)) or (isinstance(value, float) and not value.is_integer()):
        raise HttpError(400, f"{sentence(key)} must be a whole number", key)
    return whole(value)


def found[R](row: R | None, what: str) -> R:
    """The row a lookup found, or a 404 naming what was looked for."""
    if row is None:
        raise HttpError(404, f"{what} not found")
    return row


_ESCAPE = re.compile(rb"%([0-9A-Fa-f]{2})")


def _decode_segment(raw: bytes) -> str:
    """decodeURIComponent: every ``%`` starts two hex digits and the bytes are UTF-8, else ValueError."""
    if b"%" in _ESCAPE.sub(b"", raw):
        raise ValueError("a % that does not start an escape")
    return _ESCAPE.sub(lambda m: bytes([int(m.group(1), 16)]), raw).decode("utf-8")


def path_id(request: Request, what: str) -> str:
    """
    The ``:id`` of ``/<path>/:id[/...]``, decoded as Express decodes it: an escape that cannot be decoded is a 400;
    an id holding NUL cannot be a row, so it is that resource's 404 before any query runs.
    """
    raw_path = request.scope.get("raw_path")
    if isinstance(raw_path, bytes):
        segments = raw_path.split(b"?", 1)[0].split(b"/")
        try:
            value = _decode_segment(segments[2]) if len(segments) > 2 else ""
        except ValueError:
            raise HttpError(400, "the URL is not valid") from None
    else:
        value = str(request.path_params.get("id", ""))
    if "\0" in value:
        raise HttpError(404, f"{what} not found")
    return value


# ---------- Reading the body, before routing, as express.json() does ----------

_NOT_JSON = "the body is not valid JSON"


def _refuse_constant(name: str) -> object:
    """NaN, Infinity and -Infinity are Python's, not JSON's."""
    raise ValueError(f"{name} is not JSON")


def _number(text: str) -> int | float:
    """A JSON number as JavaScript reads it: a double; a whole one JavaScript holds exactly is an ``int``."""
    value = float(text)
    if value.is_integer() and abs(value) <= MAX_SAFE_INTEGER:
        return int(value)
    return value


def _unencodable(value: object) -> bool:
    """Whether any string in a parsed body (a key or a value) holds a lone surrogate, which SQLite cannot store."""
    stack = [value]
    while stack:
        item = stack.pop()
        if isinstance(item, str):
            try:
                item.encode("utf-8")
            except UnicodeEncodeError:
                return True
        elif isinstance(item, dict):
            stack.extend(item.keys())
            stack.extend(item.values())
        elif isinstance(item, list):
            stack.extend(item)
    return False


def parse_json(raw: bytes, charset: str) -> object:
    """
    The body's JSON value. Raises HttpError: 400 when it is not JSON, a 4xx when it cannot be read. As express.json(),
    only a ``utf-`` charset is read (RFC 7159 sec 8.1); any other, or one with no codec, is a 415.
    """
    if not charset.startswith("utf-"):
        raise HttpError(415, "the body could not be read")
    try:
        text = raw.decode(codecs.lookup(charset).name, "replace")
    except (LookupError, UnicodeError, ValueError):
        raise HttpError(415, "the body could not be read") from None
    text = text.removeprefix("﻿")
    if text == "":
        return {}
    try:
        value: object = json.loads(text, parse_constant=_refuse_constant, parse_int=_number, parse_float=_number)
    except (ValueError, RecursionError):
        raise HttpError(400, _NOT_JSON) from None
    if _unencodable(value):
        raise HttpError(400, "A text value holds a character the database cannot store")
    return value


def _header(scope: Scope, name: bytes) -> str | None:
    for key, value in scope.get("headers", []):
        if key.lower() == name:
            return bytes(value).decode("latin-1")
    return None


def _media(scope: Scope) -> tuple[str, str] | None:
    """``(type/subtype, charset)`` when the content type is JSON (``application/json``), else None."""
    header = _header(scope, b"content-type")
    if header is None:
        return None
    kind, _, params = header.partition(";")
    if kind.strip().lower() != "application/json":
        return None
    charset = "utf-8"
    for param in params.split(";"):
        key, _, value = param.partition("=")
        if key.strip().lower() == "charset":
            charset = value.strip().strip('"').lower()
    return kind, charset


def _decompress(raw: bytes, encoding: str) -> bytes:
    """The body as the sender wrote it: identity, gzip or deflate; any other encoding is a 415."""
    if encoding in ("", "identity"):
        return raw
    if encoding not in ("gzip", "deflate"):
        raise HttpError(415, "the body could not be read")
    inflate = zlib.decompressobj(16 + zlib.MAX_WBITS if encoding == "gzip" else zlib.MAX_WBITS)
    try:
        data = inflate.decompress(raw, BODY_LIMIT + 1)
    except zlib.error:
        raise HttpError(400, "the body could not be read") from None
    if len(data) > BODY_LIMIT:
        raise HttpError(413, "the body is too large")
    if not inflate.eof:
        raise HttpError(400, "the body could not be read")
    return data


async def _read(scope: Scope, receive: Receive, limit: int = BODY_LIMIT) -> bytes:
    """The raw body, at most ``limit`` bytes (BODY_LIMIT unless given): a declared or actual length above it is a 413."""
    length = _header(scope, b"content-length")
    if length is not None and length.strip().isdigit() and int(length) > limit:
        raise HttpError(413, "the body is too large")
    chunks: list[bytes] = []
    size = 0
    while True:
        message = await receive()
        if message["type"] != "http.request":
            break
        chunk = bytes(message.get("body", b""))
        size += len(chunk)
        if size > limit:
            raise HttpError(413, "the body is too large")
        chunks.append(chunk)
        if not message.get("more_body", False):
            break
    return b"".join(chunks)


def _route_path(raw_path: bytes) -> str | None:
    """
    The path to route on, cut at the raw path's own ``/``: Express routes on the path as sent, so an encoded slash
    (``%2F``) stays inside its segment (``/teams/a%2Fb`` is the ``:id`` route) and is never a trailing slash. Each
    segment is decoded once, a ``/`` in it kept as ``%2F``. None when the raw path is not ASCII or not absolute.
    """
    try:
        text = raw_path.split(b"?", 1)[0].decode("ascii")
    except UnicodeDecodeError:
        return None
    if not text.startswith("/"):
        return None
    return "/".join(unquote(segment).replace("/", "%2F") for segment in text.split("/"))


class BodyReader:
    """
    ASGI middleware, outermost but for errors: reads a JSON body for every request (any method, any path) before
    routing, as ``express.json()`` does, and keeps the parsed value in the request's state. A body that cannot be
    read answers here; a path's one trailing slash is dropped, as Express's non-strict routing ignores it.
    """

    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return
        raw_path = scope.get("raw_path")
        routed = _route_path(raw_path) if isinstance(raw_path, bytes) else None
        if routed is not None:
            scope["path"] = routed
        path = str(scope.get("path", "/"))
        if len(path) > 1 and path.endswith("/"):
            scope["path"] = path[:-1]
            raw_path = scope.get("raw_path")
            if isinstance(raw_path, bytes) and raw_path.endswith(b"/"):
                scope["raw_path"] = raw_path[:-1]
        media = _media(scope)
        if media is not None:
            try:
                raw = await _read(scope, receive)
                encoding = (_header(scope, b"content-encoding") or "").strip().lower()
                value = parse_json(_decompress(raw, encoding), media[1])
            except HttpError as e:
                response = JSONResponse(e.body(), status_code=e.status)
                await response(scope, receive, send)
                return
            scope.setdefault("state", {})[BODY_KEY] = value
        elif (_header(scope, b"content-type") or "").partition(";")[0].strip().lower() == "text/csv":
            try:
                scope.setdefault("state", {})[CSV_KEY] = await _read(scope, receive, CSV_LIMIT)
            except HttpError as e:
                await JSONResponse(e.body(), status_code=e.status)(scope, receive, send)
                return
        await self.app(scope, receive, send)


def request_csv(request: Request) -> bytes:
    """The bytes of a ``text/csv`` request body; a request of another type is a 400."""
    state: dict[str, object] = request.scope.get("state", {})
    body = state.get(CSV_KEY)
    if not isinstance(body, bytes):
        raise HttpError(400, "Send the file as text/csv")
    return body


# ---------- Errors -> JSON ----------


def _field(column: str) -> str:
    """``team_id`` -> ``teamId``: the generator's column names are the field names in snake case."""
    return re.sub(r"_([a-z0-9])", lambda m: m.group(1).upper(), column)


_IDENT = re.compile(r"[A-Za-z_][A-Za-z0-9_]*")


def _integrity(exc: IntegrityError, metadata: MetaData) -> tuple[int, str, str | None] | None:
    """The status, message and field for a constraint the caller's request broke, by SQLite's extended error code."""
    code = getattr(exc.orig, "sqlite_errorcode", None)
    text = str(exc.orig)
    # The app's own messages for its constraints (server/tables/__init__.py): `check:<name>`, `unique:<table>.<column>`.
    known: dict[str, dict[str, str]] = metadata.info.get("db_messages", {})

    def say(key: str, fallback: str, field: str | None = None) -> tuple[str, str | None]:
        entry = known.get(key)
        return (entry["message"], entry.get("field")) if entry else (fallback, field)

    if code in (2067, 1555):  # SQLITE_CONSTRAINT_UNIQUE, _PRIMARYKEY: "UNIQUE constraint failed: teams.name"
        m = re.fullmatch(r"UNIQUE constraint failed: ([A-Za-z0-9_]+)\.([A-Za-z0-9_]+)", text)
        if m and _IDENT.fullmatch(m.group(2)):
            field = _field(m.group(2))
            message, named = say(f"unique:{m.group(1)}.{m.group(2)}", f"{sentence(field)} is already taken", field)
            return 409, message, named
        # A unique index on an expression names itself (`index 'bookings_guest_uq'`); one on columns lists them
        # (`bookings.guest, bookings.starts_on`): the app's message is under `unique:<index>` or `unique:<table>.<a>,<b>`.
        named_index = re.fullmatch(r"UNIQUE constraint failed: index '([A-Za-z0-9_]+)'", text)
        if named_index:
            message, named = say(f"unique:{named_index.group(1)}", "A value that must be unique is already taken")
            return 409, message, named
        listed = re.fullmatch(r"UNIQUE constraint failed: ([A-Za-z0-9_]+)\.([A-Za-z0-9_]+(?:, [A-Za-z0-9_]+\.[A-Za-z0-9_]+)+)", text)
        if listed:
            columns = [listed.group(2).split(", ")[0], *(part.split(".", 1)[1] for part in listed.group(2).split(", ")[1:])]
            message, named = say(f"unique:{listed.group(1)}.{','.join(columns)}", "A value that must be unique is already taken")
            return 409, message, named
        return 409, "A value that must be unique is already taken", None
    if code == 787:  # SQLITE_CONSTRAINT_FOREIGNKEY: names no column; the routers check refs first
        return 400, "A reference does not match an existing row", None
    if code == 1811:  # SQLITE_CONSTRAINT_TRIGGER: a RESTRICT foreign key refused a delete
        return 409, "This can't be deleted while other records depend on it", None
    if code == 275:  # SQLITE_CONSTRAINT_CHECK: "CHECK constraint failed: players_age_min"
        m = re.fullmatch(r"CHECK constraint failed: ([A-Za-z0-9_]+)", text)
        if m and m.group(1).endswith("_computed"):
            # A computed column Postgres could not work out: its data exception, as the TypeScript app says.
            return 400, "A value is not valid for the database", None
        if m:
            message, named = say(f"check:{m.group(1)}", "A value is out of range")
            return 400, message, named
        return 400, "A value is out of range", None
    if code == 1299:  # SQLITE_CONSTRAINT_NOTNULL
        return 400, "A value is not valid for the database", None
    return None


def install(app: FastAPI, metadata: MetaData) -> None:
    """
    The body reader and the error handlers. HttpError -> its status and message; a route or method the app does
    not serve -> 404 ``not found`` (never a 405); a constraint the request broke -> 409 or 400 naming the field;
    anything else -> logged and 500 ``internal error``.
    """

    async def http_error(request: Request, exc: Exception) -> Response:
        if not isinstance(exc, HttpError):
            return await internal(request, exc)
        if exc.status >= 500:
            log.error("%s %s answered %d: %s", request.method, request.url.path, exc.status, exc.message)
        return JSONResponse(exc.body(), status_code=exc.status)

    async def not_found(request: Request, exc: Exception) -> Response:
        status = exc.status_code if isinstance(exc, StarletteHTTPException) else 404
        if status in (404, 405):
            return JSONResponse({"error": "not found"}, status_code=404)
        return JSONResponse({"error": "the request is not valid"}, status_code=status if 400 <= status < 500 else 400)

    async def bad_request(request: Request, exc: Exception) -> Response:
        _ = (request, exc)
        return JSONResponse({"error": "the request is not valid"}, status_code=400)

    async def integrity(request: Request, exc: Exception) -> Response:
        answer = _integrity(exc, metadata) if isinstance(exc, IntegrityError) else None
        if answer is None:
            return await internal(request, exc)
        body = {"error": answer[1]} if answer[2] is None else {"error": answer[1], "field": answer[2]}
        return JSONResponse(body, status_code=answer[0])

    async def internal(request: Request, exc: Exception) -> Response:
        log.error("%s %s failed", request.method, request.url.path, exc_info=exc)
        return JSONResponse({"error": "internal error"}, status_code=500)

    app.add_middleware(BodyReader)
    app.add_exception_handler(HttpError, http_error)
    app.add_exception_handler(StarletteHTTPException, not_found)
    app.add_exception_handler(RequestValidationError, bad_request)
    app.add_exception_handler(IntegrityError, integrity)
    app.add_exception_handler(Exception, internal)


def client_error(exc: Exception, metadata: MetaData) -> tuple[str, str | None] | None:
    """
    What the caller is told about an error they caused, as ``(message, field)``: an HttpError's, or a constraint the
    request broke (see ``install``); None for anything else (a bug, which stays a 500). A CSV import uses it to say which
    line broke a rule.
    """
    if isinstance(exc, HttpError):
        return exc.message, exc.field
    answer = _integrity(exc, metadata) if isinstance(exc, IntegrityError) else None
    return None if answer is None else (answer[1], answer[2])
