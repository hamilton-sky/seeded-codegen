"""Shared pieces: the API error, request reading and checking, query parsing and database sessions."""

import json
from collections.abc import Mapping
from typing import Any, TypeVar

from fastapi import Request
from pydantic import BaseModel, ValidationError
from sqlalchemy import Engine
from sqlalchemy.orm import Session

M = TypeVar("M", bound=BaseModel)


class ApiError(Exception):
    """A refusal. The API answers it as JSON `{"error": message}` with this status."""

    def __init__(self, status: int, message: str) -> None:
        super().__init__(message)
        self.status = status
        self.message = message


def open_session(request: Request) -> Session:
    engine: Engine = request.app.state.engine
    return Session(engine, expire_on_commit=False)


async def read_object(request: Request) -> dict[str, Any]:
    raw = await request.body()
    try:
        data: object = json.loads(raw)
    except ValueError:
        raise ApiError(400, "the body must be a JSON object") from None
    if not isinstance(data, dict):
        raise ApiError(400, "the body must be a JSON object")
    return {str(key): value for key, value in data.items()}


def validate(model: type[M], data: Mapping[str, Any]) -> M:
    try:
        return model.model_validate(data)
    except ValidationError as exc:
        problem = exc.errors()[0]
        where = ".".join(str(part) for part in problem["loc"])
        raise ApiError(400, f"{where}: {problem['msg']}") from None


def editable(body: Mapping[str, Any], model: type[BaseModel]) -> dict[str, Any]:
    """The keys of a request body that the model knows; anything else (such as a server-set status) is dropped."""
    names = model.model_fields.keys()
    return {key: value for key, value in body.items() if key in names}


def text_param(params: Mapping[str, str], name: str) -> str | None:
    value = params.get(name)
    return value if value else None


def choice_param(params: Mapping[str, str], name: str, options: tuple[str, ...]) -> str | None:
    value = text_param(params, name)
    if value is not None and value not in options:
        raise ApiError(400, f"{name} must be one of {', '.join(options)}")
    return value


def int_param(params: Mapping[str, str], name: str, minimum: int | None = None) -> int | None:
    value = text_param(params, name)
    if value is None:
        return None
    try:
        number = int(value)
    except ValueError:
        raise ApiError(400, f"{name} must be a whole number") from None
    if minimum is not None and number < minimum:
        raise ApiError(400, f"{name} must be at least {minimum}")
    return number
