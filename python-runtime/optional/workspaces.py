"""
Workspaces: the one place a row is tied to a workspace, and the routes that create, list, switch and fill them. Copied
as is into a generated Python app (server/workspaces.py) only when the spec says ``auth.workspaces``: the counterpart of
the TypeScript app's src/server/workspaces.ts, with the same routes and answers.

Every generated query on a resource goes through ``scoped()``: no router writes a bare ``where(id == ...)``, so a route
cannot forget the filter (tests/test_workspace_scope.py reads the routers and fails if one does). A row in another
workspace is therefore a 404, exactly as a missing one, so rows cannot be told apart by trying ids.
"""

from collections.abc import Sequence
from typing import NamedTuple

import sqlalchemy as sa
from fastapi import APIRouter, Request
from fastapi.responses import JSONResponse
from sqlalchemy import Connection
from sqlalchemy.dialects import sqlite

from server.auth import User, user_of
from server.db import Database
from server.http import JS_SPACE, HttpError, js_length, request_body
from server.login import OpenWorkspace
from server.tables import auth as auth_tables
from server.tables import new_id, now
from server.tables import workspaces as tables

Condition = sa.ColumnElement[bool]


def scoped(table: sa.Table, ws: str, *conds: Condition | None) -> Condition:
    """
    The condition that selects rows of ``table`` in workspace ``ws``, and ``conds`` besides. Every query on a resource's
    rows is ``.where(scoped(table, ws, ...))``.
    """
    return sa.and_(table.c["workspace_id"] == ws, *[c for c in conds if c is not None])


def every_workspace(*conds: Condition | None) -> Condition | None:
    """
    The one query that is not in a workspace: a scheduled job looking for rows to move in every workspace. Each row it
    finds is then worked on in its own workspace, through ``scoped()``.
    """
    given = [c for c in conds if c is not None]
    return sa.and_(*given) if given else None


def workspace_of(request: Request) -> str:
    """The open workspace of the caller: 401 without a user, 403 for a user who is in no workspace."""
    user = user_of(request)
    if user is None:
        raise HttpError(401, "sign in first: this needs a user")
    if not user.workspace_id:
        raise HttpError(403, "you are not in a workspace: create one or ask to be added to one")
    return user.workspace_id


class Ref(NamedTuple):
    """A reference a body sets: the parent's table, the id, the field it is written in and what to say when it is not there."""

    table: sa.Table
    id: object
    field: str
    message: str


def assert_refs(conn: Connection, ws: str, refs: Sequence[Ref]) -> None:
    """
    A reference to a row of another workspace is as good as one to no row: each ``id`` must be a row of ``table`` in
    ``ws``, else 400 with ``message`` about ``field``. (The database's foreign key alone would accept another workspace's row.)
    """
    for ref in refs:
        c = ref.table.c["id"]
        found = isinstance(ref.id, str) and conn.execute(sa.select(c).where(scoped(ref.table, ws, c == ref.id)).limit(1)).first() is not None
        if not found:
            raise HttpError(400, ref.message, ref.field)


def _received(value: object) -> str:
    """What a body value is, as the TypeScript app's validation names it."""
    if value is None:
        return "null"
    if isinstance(value, bool):
        return "boolean"
    if isinstance(value, (int, float)):
        return "number"
    if isinstance(value, list):
        return "array"
    return "object" if isinstance(value, dict) else "string"


def _text(body: dict[str, object], key: str, *, optional: bool = False) -> str | None:
    """A body value that must be text (JavaScript's trim applied): else a 400 naming it."""
    value = body.get(key)
    if value is None and optional:
        return None
    if not isinstance(value, str):
        raise HttpError(400, f"Invalid input: expected string, received {'undefined' if key not in body else _received(value)}", key)
    return value.strip(JS_SPACE)


class Workspaces:
    """What sign-in asks of workspaces (server/login.py's LoginWorkspaces), and the routes under /api/workspaces."""

    def __init__(self, db: Database, roles: Sequence[str], default_role: str | None = None) -> None:
        self.db = db
        self.roles = tuple(roles)
        self.default_role = default_role

    def _role(self, role: str | None) -> str | None:
        return role if role is not None and role in self.roles else None

    def activate(self, conn: Connection, session_id: str, workspace_id: str) -> None:
        """Opens ``workspace_id`` for the session."""
        table = tables.active_workspace
        insert = sqlite.insert(table).values(session_id=session_id, workspace_id=workspace_id, updated_at=now())
        conn.execute(insert.on_conflict_do_update(index_elements=[table.c["session_id"]], set_={"workspace_id": workspace_id, "updated_at": now()}))

    def _first_of(self, conn: Connection, user_id: str) -> OpenWorkspace | None:
        m = tables.membership.c
        first = conn.execute(
            sa.select(m.workspace_id, m.role).where(m.user_id == user_id).order_by(m.created_at.asc(), m.id.asc()).limit(1)
        ).first()
        return None if first is None else OpenWorkspace(first.workspace_id, self._role(first.role))

    def _create_for(self, conn: Connection, user_id: str, name: str) -> tuple[str, str]:
        """A workspace of the person's own, with them its admin: its id and name."""
        made = conn.execute(sa.insert(tables.workspace).values(name=name, created_by=user_id).returning(tables.workspace.c["id"])).scalar_one()
        conn.execute(sa.insert(tables.membership).values(user_id=user_id, workspace_id=made, role="admin"))
        return made, name

    def session_created(self, conn: Connection, user_id: str, session_id: str) -> None:
        """A session was created: open the person's first workspace, making them one of their own when they have none."""
        first = self._first_of(conn, user_id)
        if first is None:
            who = conn.execute(sa.select(auth_tables.user.c.name).where(auth_tables.user.c.id == user_id)).scalar_one_or_none()
            label = ((who or "My").strip(JS_SPACE)[:40]) or "My"
            made, _ = self._create_for(conn, user_id, f"{label}'s workspace")
            first = OpenWorkspace(made, "admin")
        self.activate(conn, session_id, first.workspace_id)

    def resolve(self, conn: Connection, user_id: str, session_id: str) -> OpenWorkspace | None:
        """The workspace the session has open and the person's role in it; None when they are in none."""
        a, m = tables.active_workspace.c, tables.membership.c
        open_one = conn.execute(
            sa.select(m.workspace_id, m.role)
            .select_from(tables.active_workspace.join(tables.membership, sa.and_(m.workspace_id == a.workspace_id, m.user_id == user_id)))
            .where(a.session_id == session_id)
        ).first()
        if open_one is not None:
            return OpenWorkspace(open_one.workspace_id, self._role(open_one.role))
        # Taken out of the workspace they had open: the first they are still in.
        first = self._first_of(conn, user_id)
        if first is not None:
            self.activate(conn, session_id, first.workspace_id)
        return first

    def test_join(self, conn: Connection, user_id: str, workspace_id: str, role: str | None) -> None:
        """Test sign-in only: puts ``user_id`` in workspace ``workspace_id`` (made if new) with ``role``."""
        conn.execute(sqlite.insert(tables.workspace).values(id=workspace_id, name=workspace_id, created_by=user_id).on_conflict_do_nothing())
        m = tables.membership
        insert = sqlite.insert(m).values(id=new_id(), user_id=user_id, workspace_id=workspace_id, role=role)
        conn.execute(insert.on_conflict_do_update(index_elements=[m.c["user_id"], m.c["workspace_id"]], set_={"role": role}))

    def router(self) -> APIRouter:
        """The routes under /api/workspaces."""
        routes = APIRouter()
        db = self.db

        def who(request: Request) -> User:
            user = user_of(request)
            if user is None:
                raise HttpError(401, "sign in first: this needs a user")
            return user

        def session_of(user: User) -> str:
            if user.session_id is None:
                raise HttpError(401, "sign in first: this needs a session")
            return user.session_id

        def mine(conn: Connection, user_id: str, workspace_id: str | None = None) -> list[dict[str, object]]:
            m, w = tables.membership.c, tables.workspace.c
            query = (
                sa.select(w.id, w.name, m.role)
                .select_from(tables.membership.join(tables.workspace, w.id == m.workspace_id))
                .where(m.user_id == user_id)
                .order_by(m.created_at.asc(), m.id.asc())
            )
            if workspace_id is not None:
                query = query.where(m.workspace_id == workspace_id)
            return [{"id": r.id, "name": r.name, "role": self._role(r.role)} for r in conn.execute(query)]

        @routes.api_route("/api/workspaces", methods=["GET", "HEAD"])
        def list_workspaces(request: Request) -> JSONResponse:
            """GET /api/workspaces: the workspaces the caller is in, and the one this session has open."""
            user = who(request)
            with db.transaction() as conn:
                return JSONResponse({"active": user.workspace_id, "items": mine(conn, user.id)})

        @routes.post("/api/workspaces")
        def create_workspace(request: Request) -> JSONResponse:
            """POST /api/workspaces: a workspace of the caller's own, which they are the admin of and which is now the open one."""
            user = who(request)
            name = _text(request_body(request), "name")
            assert name is not None
            if js_length(name) < 1:
                raise HttpError(400, "Enter a name", "name")
            if js_length(name) > 60:
                raise HttpError(400, "A name is at most 60 characters", "name")
            with db.transaction() as conn:
                made, label = self._create_for(conn, user.id, name)
                self.activate(conn, session_of(user), made)
            return JSONResponse({"id": made, "name": label, "role": "admin"}, status_code=201)

        @routes.post("/api/workspaces/switch")
        def switch_workspace(request: Request) -> JSONResponse:
            """POST /api/workspaces/switch: opens one of the caller's workspaces for this session."""
            user = who(request)
            target = request_body(request).get("workspaceId")
            if not isinstance(target, str):
                raise HttpError(400, f"Invalid input: expected string, received {'undefined' if target is None else _received(target)}", "workspaceId")
            if target == "":
                raise HttpError(400, "Choose a workspace", "workspaceId")
            with db.transaction() as conn:
                found = mine(conn, user.id, target)
                if not found:
                    raise HttpError(404, "workspace not found")
                self.activate(conn, session_of(user), target)
            return JSONResponse(found[0])

        @routes.api_route("/api/workspaces/members", methods=["GET", "HEAD"])
        def list_members(request: Request) -> JSONResponse:
            """GET /api/workspaces/members: who is in the open workspace, with the role each has there."""
            ws = workspace_of(request)
            m, u = tables.membership.c, auth_tables.user.c
            with db.transaction() as conn:
                rows = conn.execute(
                    sa.select(m.user_id, u.name, u.email, m.role)
                    .select_from(tables.membership.join(auth_tables.user, u.id == m.user_id))
                    .where(m.workspace_id == ws)
                    .order_by(m.created_at.asc(), m.id.asc())
                )
                return JSONResponse([{"userId": r.user_id, "name": r.name, "email": r.email, "role": self._role(r.role)} for r in rows])

        @routes.post("/api/workspaces/members")
        def add_member(request: Request) -> JSONResponse:
            """POST /api/workspaces/members: an admin adds the person with this email to the open workspace (or changes their role)."""
            ws = workspace_of(request)
            user = who(request)
            if user.role != "admin":
                raise HttpError(403, "only a workspace admin can add people")
            body = request_body(request)
            email = _text(body, "email")
            assert email is not None
            if email == "":
                raise HttpError(400, "Enter an email", "email")
            asked = body.get("role")
            if asked is not None and not isinstance(asked, str):
                raise HttpError(400, f"Invalid input: expected string, received {_received(asked)}", "role")
            role = self.default_role if asked is None else (None if asked == "" else asked)
            if role is not None and role not in self.roles:
                raise HttpError(400, f"role must be one of: {', '.join(self.roles) or '(no roles)'}", "role")
            m, u = tables.membership, auth_tables.user.c
            with db.transaction() as conn:
                person = conn.execute(sa.select(u.id).where(u.email == email.lower())).scalar_one_or_none()
                if person is None:
                    raise HttpError(404, f"nobody has an account with the email {email} yet: they need to sign up first", "email")
                existing = conn.execute(sa.select(m.c["id"]).where(m.c["user_id"] == person, m.c["workspace_id"] == ws)).scalar_one_or_none()
                if existing is None:
                    conn.execute(sa.insert(m).values(user_id=person, workspace_id=ws, role=role))
                else:
                    conn.execute(sa.update(m).where(m.c["id"] == existing).values(role=role))
            return JSONResponse({"userId": person, "email": email.lower(), "role": role}, status_code=201 if existing is None else 200)

        return routes

