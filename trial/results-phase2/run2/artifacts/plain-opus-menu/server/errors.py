"""JSON errors: every failure is {"error": message}."""

from __future__ import annotations

from typing import Any

from fastapi import FastAPI, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException


class ApiError(HTTPException):
    def __init__(self, status: int, message: str) -> None:
        super().__init__(status_code=status, detail=message)


def bad(message: str) -> ApiError:
    return ApiError(400, message)


def not_found(what: str) -> ApiError:
    return ApiError(404, f"{what} not found")


def conflict(message: str) -> ApiError:
    return ApiError(409, message)


def describe(errors: Any) -> str:
    try:
        first = errors[0]
        loc = [str(p) for p in first.get("loc", ()) if p not in ("body", "query")]
        msg = str(first.get("msg", "invalid input"))
        if msg.startswith("Value error, "):
            return msg[len("Value error, ") :]
        if first.get("type") == "missing":
            return f"{'.'.join(loc) or 'body'} is required"
        if first.get("type") == "model_attributes_type" or not loc:
            return "body must be a JSON object" if not loc else msg
        return f"{'.'.join(loc)}: {msg}"
    except (IndexError, KeyError, TypeError, AttributeError):
        return "invalid input"


def install(app: FastAPI) -> None:
    @app.exception_handler(RequestValidationError)
    async def _invalid(_: Request, exc: RequestValidationError) -> JSONResponse:
        return JSONResponse({"error": describe(exc.errors())}, status_code=400)

    @app.exception_handler(StarletteHTTPException)
    async def _http(_: Request, exc: StarletteHTTPException) -> JSONResponse:
        message = exc.detail if isinstance(exc.detail, str) else "error"
        if exc.status_code == 404 and message == "Not Found":
            message = "not found"
        return JSONResponse(
            {"error": message}, status_code=exc.status_code, headers=exc.headers
        )
