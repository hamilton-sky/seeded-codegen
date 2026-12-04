"""What a generated router and the hand-written server/<module>_custom.py share.

Copied as is into a generated Python app (server/hooks.py) only when some resource declares hooks or custom actions:
the counterpart of the TypeScript app's src/server/hooks.ts.
"""

from collections.abc import Callable
from dataclasses import dataclass
from typing import Any, Literal

from fastapi import Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel
from sqlalchemy import Connection, Row

from server.db import Database
from server.http import BODY_KEY, path_id


@dataclass(frozen=True)
class HookContext:
    """
    Passed to every hook and action handler. ``db`` is the transaction the hook and its write share: the router opens
    it before the first hook and commits it after the last, so a raise anywhere in it, an after-hook included, undoes
    the write. Every request of the app runs inside one process-wide lock (server/db.py), so a check a hook makes
    still holds when the write runs. With workspaces, ``workspace_id`` is the workspace the request works in (None
    otherwise): a query a hook makes on a resource's rows is ``where(scoped(table, ctx.workspace_id, ...))``.
    """

    db: Connection
    workspace_id: str | None = None


@dataclass(frozen=True)
class InputChange[I]:
    """A PUT (``op="replace"``) or PATCH (``op="update"``) about to be written; ``input`` is the validated body."""

    op: Literal["update", "replace"]
    input: I


@dataclass(frozen=True)
class CounterChange:
    """A counter request about to be written: ``action`` is the counter's route name, ``delta`` the amount sent."""

    action: str
    delta: int
    op: Literal["counter"] = "counter"


#: What before_update sees: ``change.op == "counter"`` tells a CounterChange from an InputChange.
type Change[I] = InputChange[I] | CounterChange


def request_json(request: Request) -> object:
    """The request's parsed JSON body as it was sent (any JSON value); ``{}`` when there was no JSON body."""
    state: dict[str, object] = request.scope.get("state", {})
    return state.get(BODY_KEY, {})


def action_route[R: BaseModel](
    db: Database,
    what: str,
    load: Callable[[Connection, str], Row[Any]],
    model: type[R],
    handler: Callable[[R, object, HookContext], R],
) -> Callable[[Request], JSONResponse]:
    """
    ``POST /<path>/:id/<action>``: in one transaction, loads the row through it (``load``'s 404 naming ``what`` when
    there is none, and then the handler is not called) and calls the handler with the row, the request body and the
    context; answers 200 with the row it returns. A raise in the handler undoes its writes: HttpError answers its
    status, anything else 500.
    """

    def endpoint(request: Request) -> JSONResponse:
        row_id = path_id(request, what)
        body = request_json(request)
        with db.transaction() as conn:
            row = model.model_validate(load(conn, row_id)._mapping)
            result = handler(row, body, HookContext(db=conn))
            return JSONResponse(result.model_dump(mode="json", by_alias=True))

    return endpoint
