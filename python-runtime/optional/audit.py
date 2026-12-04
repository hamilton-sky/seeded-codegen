"""
The audit log's writer and its one route. ``audit()`` records one change inside the transaction that makes it, so a
change that is undone leaves no entry and one that commits is never missing; ``GET /audit`` reads the log, for the roles
the spec names. There is no route that updates or deletes an entry, and the database refuses both (the triggers in
``metadata.info["after_migrate"]``, server/tables/__init__.py). Copied as is into a generated Python app (server/audit.py) only when the spec says ``audit``:
the counterpart of the TypeScript app's src/server/audit.ts.
"""

import json
from collections.abc import Sequence
from dataclasses import dataclass
from typing import Any

import sqlalchemy as sa
from fastapi import APIRouter, Request
from fastapi.responses import JSONResponse
from sqlalchemy import Connection

from server.auth import User, user_of
from server.db import Database
from server.http import HttpError, iso_utc
from server.listing import page_params
from server.tables.audit import audit_log as log

type Row = dict[str, Any]


@dataclass(frozen=True)
class Actor:
    """Who did it: a user, ``system`` (a job) or nobody (an app whose rules let anyone write)."""

    id: str | None
    role: str | None
    workspace_id: str | None


def actor_of(user: User | None) -> Actor:
    """The actor of a signed-in caller (nobody: no user)."""
    return Actor(None, None, None) if user is None else Actor(user.id, user.role, user.workspace_id)


def system_actor(workspace_id: str | None = None) -> Actor:
    """The actor of a scheduled job, working in ``workspace_id``."""
    return Actor("system", None, workspace_id)


def _differing(before: Row | None, after: Row | None) -> list[str]:
    """The names of the keys whose values differ between two rows, in order."""
    keys = list(dict.fromkeys([*(before or {}), *(after or {})]))

    def text(value: object) -> str:
        return json.dumps(value, sort_keys=True, default=str)

    return [k for k in keys if text((before or {}).get(k)) != text((after or {}).get(k))]


def audit(conn: Connection, actor: Actor, *, resource: str, action: str, before: Row | None, after: Row | None) -> None:
    """
    Appends one entry through ``conn``, the transaction of the change. A change that touched nothing (before and after
    the same) is not an entry. An update, transition, action or counter keeps only the fields that changed; a create and
    a delete keep the whole row. ``resource`` is the resource's name (``Order``); ``action`` is create, update, delete,
    or the name of the transition, action or counter.
    """
    row = after if after is not None else before
    if row is None or not isinstance(row.get("id"), str):
        raise ValueError("audit: the change has no row")
    changed = _differing(before, after)
    whole = before is None or after is None
    if not whole and not changed:
        return

    def pick(r: Row | None) -> Row | None:
        return None if r is None else r if whole else {k: r.get(k) for k in changed}

    workspace = row.get("workspaceId")
    conn.execute(
        sa.insert(log).values(
            actor_id=actor.id,
            actor_role=actor.role,
            workspace_id=workspace if isinstance(workspace, str) else actor.workspace_id,
            resource=resource,
            row_id=row["id"],
            action=action,
            changed=changed,
            before=pick(before),
            after=pick(after),
        )
    )


def _one(request: Request, key: str) -> str | None:
    """A query value that must be one short text."""
    values = request.query_params.getlist(key)
    if not values:
        return None
    if len(values) > 1 or len(values[0]) > 200 or "\0" in values[0]:
        raise HttpError(400, f"{key} must be one short text")
    return values[0]


def audit_router(db: Database, readers: Sequence[str], workspaces: bool) -> APIRouter:
    """
    ``GET /audit?resource=&id=&user=&action=&limit=&offset=``: newest first, as ``{"items", "total"}``. Only a user whose
    role is one of ``readers`` (401 without a user, 403 for another role). With workspaces, only the open workspace's entries.
    """
    routes = APIRouter()

    @routes.api_route("/audit", methods=["GET", "HEAD"])
    def read_log(request: Request) -> JSONResponse:
        """GET /audit: the entries the caller may read, newest first."""
        user = user_of(request)
        if user is None:
            raise HttpError(401, "sign in first: this needs a user")
        if user.role is None or user.role not in readers:
            raise HttpError(403, "you are not allowed to read the audit log")
        workspace = (user.workspace_id or None) if workspaces else None
        if workspaces and workspace is None:
            raise HttpError(403, "you are not in a workspace: create one or ask to be added to one")
        conds: list[sa.ColumnElement[bool]] = []
        if workspace is not None:
            conds.append(log.c["workspace_id"] == workspace)
        for key, column in (("resource", "resource"), ("id", "row_id"), ("user", "actor_id"), ("action", "action")):
            value = _one(request, key)
            if value is not None:
                conds.append(log.c[column] == value)
        limit, offset = page_params(request.query_params, 50, 200)
        with db.transaction() as conn:
            rows = conn.execute(sa.select(log).where(*conds).order_by(log.c["seq"].desc()).limit(limit).offset(offset)).all()
            total = conn.execute(sa.select(sa.func.count()).select_from(log).where(*conds)).scalar_one()
        items = [
            {
                "id": m["id"],
                "seq": m["seq"],
                "at": iso_utc(m["at"]),
                "actorId": m["actor_id"],
                "actorRole": m["actor_role"],
                "workspaceId": m["workspace_id"],
                "resource": m["resource"],
                "rowId": m["row_id"],
                "action": m["action"],
                "changed": m["changed"],
                "before": m["before"],
                "after": m["after"],
            }
            for m in (r._mapping for r in rows)
        ]
        return JSONResponse({"items": items, "total": total})

    return routes
