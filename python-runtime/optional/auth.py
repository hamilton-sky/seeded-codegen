"""
Who is calling, and the permission checks the generated routers make. Copied as is into a generated Python app
(server/auth.py) only when the spec declares ``auth``: the counterpart of the TypeScript app's src/server/auth.ts.

A rule is a tuple of "anyone" (no user needed), "user" (any signed-in user), "owner" (the user the row's owner field
names) and role names. No user where one is needed answers 401; a user the rule does not allow answers 403.
"""

from collections.abc import Callable, Sequence
from dataclasses import dataclass

from fastapi import Request
from fastapi.responses import JSONResponse
from starlette.concurrency import run_in_threadpool

from server.http import ASGIApp, HttpError, Receive, Scope, Send, js_blank

#: Where the caller is kept in the request's state (beside the parsed body).
USER_KEY = "user"

#: Calls under this path are the sign-in routes' own: they work out who is calling themselves.
LOGIN_PREFIX = "/api/auth/"


@dataclass(frozen=True)
class User:
    """
    The signed-in caller: their id, and their role (None when they have none). In an app with workspaces the role is the
    one they have in the workspace they have open (``workspace_id``), and ``session_id`` is the session that opened it.
    """

    id: str
    role: str | None
    workspace_id: str | None = None
    session_id: str | None = None


#: How the app learns who is calling: a user, or None for nobody. It may raise HttpError(401, ...).
type Identify = Callable[[Request], User | None]


def header_user(request: Request, roles: Sequence[str]) -> User | None:
    """
    The default identify: the ``x-user-id`` header is the user's id and ``x-user-role`` their role, as an auth proxy in
    front of the app sets them. A role that is not one of ``roles`` is a 401: the caller says they are something the
    app has no rule for.
    """
    user_id = request.headers.get("x-user-id")
    if user_id is None or js_blank(user_id):
        return None
    if len(user_id) > 200 or "\0" in user_id:
        raise HttpError(401, "x-user-id is not a user id")
    role = request.headers.get("x-user-role")
    if role is None or role == "":
        return User(user_id, None)
    if role not in roles:
        raise HttpError(401, f"x-user-role must be one of: {', '.join(roles) or '(no roles)'}")
    return User(user_id, role)


class Authenticate:
    """
    ASGI middleware, inside the body reader and before every router: works out the caller (``identify`` runs in the
    threadpool, as it may read the database) and keeps it in the request's state. A failure answers here, as a 401 does.
    """

    def __init__(self, app: ASGIApp, identify: Identify) -> None:
        self.app = app
        self.identify = identify

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http" or str(scope.get("path", "")).startswith(LOGIN_PREFIX):
            await self.app(scope, receive, send)
            return
        try:
            user = await run_in_threadpool(self.identify, Request(scope))
        except HttpError as e:
            await JSONResponse(e.body(), status_code=e.status)(scope, receive, send)
            return
        scope.setdefault("state", {})[USER_KEY] = user
        await self.app(scope, receive, send)


def user_of(request: Request) -> User | None:
    """The caller Authenticate found."""
    state: dict[str, object] = request.scope.get("state", {})
    user = state.get(USER_KEY)
    return user if isinstance(user, User) else None


def _allows(user: User | None, rule: Sequence[str], owner: str | None) -> bool:
    """Whether the rule lets the user act on a row owned by ``owner`` (None: no row, or no owner)."""
    if "anyone" in rule:
        return True
    if user is None:
        return False
    if "user" in rule:
        return True
    if user.role is not None and user.role in rule:
        return True
    return "owner" in rule and owner is not None and owner == user.id


def allow(user: User | None, rule: Sequence[str], owner: str | None = None) -> None:
    """Raises 401 when the rule needs a user and there is none, 403 when it does not allow this user."""
    if _allows(user, rule, owner):
        return
    if user is None:
        raise HttpError(401, "sign in first: this needs a user")
    raise HttpError(403, "you are not allowed to do this")


def require_user(user: User | None) -> User:
    """The caller, who must be signed in: for the code that stores their id after a rule has let them through."""
    if user is None:
        raise HttpError(401, "sign in first: this needs a user")
    return user


def can_read(user: User | None, rule: Sequence[str], owner: str | None) -> bool:
    """Whether the user may read a row owned by ``owner``; nobody, where the rule needs a user, is a 401."""
    if user is None and "anyone" not in rule:
        raise HttpError(401, "sign in first: this needs a user")
    return _allows(user, rule, owner)


def read_scope(user: User | None, rule: Sequence[str]) -> str | None:
    """
    Which rows a list holds for this user: None for every row, or a user id for only the rows that user owns (when the
    rule allows them only as "owner"). 401 without a user where one is needed; 403 when the rule allows the user nothing.
    """
    if _allows(user, rule, None):
        return None
    if user is None:
        raise HttpError(401, "sign in first: this needs a user")
    if "owner" in rule:
        return user.id
    raise HttpError(403, "you are not allowed to do this")
