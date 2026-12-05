"""
Real sign-in for an app whose spec says ``auth.providers``: the routes under /api/auth (password and Google), the
session as the app's identify(), and a test-only "sign in as". Copied as is into a generated Python app (server/login.py)
only then: the counterpart of the TypeScript app's src/server/login.ts, with the same routes, JSON and cookie
behaviour (that app uses Better Auth; this one Authlib for Google, argon2 for passwords and the app's own tables).

What the person running the app sets (create_login refuses to start without what it needs, naming each variable):

``AUTH_SECRET``          at least 32 random characters; required when NODE_ENV=production
``AUTH_BASE_URL``        where the app is reached, e.g. https://notes.example.com; required when NODE_ENV=production
``GOOGLE_CLIENT_ID``, ``GOOGLE_CLIENT_SECRET``
                         with the google provider: an OAuth client of type Web application, whose redirect URI is
                         <AUTH_BASE_URL>/api/auth/callback/google
``AUTH_TEST_SIGNIN=1``   tests only: adds POST /api/auth/test/sign-in {id, role?, workspace?}. Refused when NODE_ENV=production.
``AUTH_GOOGLE_ISSUER``   tests only: a fake OpenID provider standing in for Google. Refused when NODE_ENV=production.

A session is a random token in the auth_session table, sent as a signed cookie (HttpOnly, SameSite=Lax, Secure when
AUTH_BASE_URL is https) for seven days. Google is the authorization code flow with PKCE (S256), a state that is both
stored here and bound to the browser that began it by a cookie, and an ID token whose signature, issuer, audience,
expiry and nonce are checked. A Google sign-in never joins an existing account by its email address alone: that is how
an account made with someone else's address is taken over once its owner arrives, so it ends at ``account_not_linked``.
"""

import base64
import hashlib
import hmac
import json
import logging
import secrets
import threading
import uuid
from collections.abc import Mapping
from dataclasses import dataclass
from datetime import timedelta
from typing import Any, NamedTuple, Never, Protocol, cast
from urllib.parse import urlencode, urlsplit

import sqlalchemy as sa
from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerificationError
from authlib.integrations.httpx_client import OAuth2Client
from authlib.oidc.core import CodeIDToken
from fastapi import APIRouter, Request
from fastapi.responses import JSONResponse, RedirectResponse, Response
from joserfc import jwt
from joserfc.errors import JoseError
from joserfc.jwk import KeySet, KeySetSerialization
from joserfc.jws import JWSRegistry
from sqlalchemy import Connection

from server.auth import Identify, User
from server.db import Database
from server.http import HttpError, StartupError, is_email, iso_utc, request_body
from server.tables import auth as tables
from server.tables import now

log = logging.getLogger("server")

GOOGLE_ISSUER = "https://accounts.google.com"
SESSION_COOKIE = "app.session_token"
STATE_COOKIE = "app.oauth_state"
SESSION_DAYS = 7
STATE_MINUTES = 10
PASSWORD_MIN = 8
PASSWORD_MAX = 128
#: What a test sign-in may call itself: the TypeScript app's TEST_ID.
TEST_ID_LENGTH = 64
TEST_ID_CHARS = frozenset("ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789._-")


@dataclass(frozen=True)
class LoginOptions:
    """What the spec says: the roles, the providers ("password", "google") and the role a new person gets."""

    roles: tuple[str, ...]
    providers: tuple[str, ...]
    default_role: str | None = None


#: The workspace test sign-in puts people in when it is not told one: every test user shares it, as they would a team.
TEST_WORKSPACE = "test-workspace"


class OpenWorkspace(NamedTuple):
    """The workspace a session has open, and the person's role in it (None: they have none there)."""

    workspace_id: str
    role: str | None


class LoginWorkspaces(Protocol):
    """What an app with workspaces plugs into sign-in (server/workspaces.py's Workspaces; named here so this file stands alone)."""

    def session_created(self, conn: Connection, user_id: str, session_id: str) -> None:
        """A session was created: open the person's first workspace, making them one of their own when they have none."""
        ...

    def resolve(self, conn: Connection, user_id: str, session_id: str) -> OpenWorkspace | None:
        """The workspace the session has open and the person's role in it; None when they are in none."""
        ...

    def test_join(self, conn: Connection, user_id: str, workspace_id: str, role: str | None) -> None:
        """Test sign-in only: puts ``user_id`` in workspace ``workspace_id`` (made if new) with ``role``."""
        ...

    def activate(self, conn: Connection, session_id: str, workspace_id: str) -> None:
        """Opens ``workspace_id`` for the session."""
        ...


@dataclass(frozen=True)
class Login:
    """What the app mounts: the routes under /api/auth, the session as identify(), and whether test sign-in exists."""

    router: APIRouter
    identify: Identify
    test_signin: bool


def login_problems(options: LoginOptions, env: Mapping[str, str]) -> list[str]:
    """Why the app cannot start with this environment: one line per problem (none: it can)."""
    problems: list[str] = []
    production = env.get("NODE_ENV") == "production"
    if "google" in options.providers:
        for name in ("GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET"):
            if not env.get(name):
                what = "client id" if name.endswith("ID") else "client secret"
                problems.append(
                    f"{name} is not set: sign-in with Google is on, so create an OAuth client (type Web application) "
                    f"in Google Cloud Console and set {name} to its {what}."
                )
    secret = env.get("AUTH_SECRET")
    if secret is None or secret == "":
        if production:
            problems.append(
                "AUTH_SECRET is not set: it signs the session cookies; set it to at least 32 random characters "
                "(for example the output of: openssl rand -base64 32)."
            )
    elif len(secret) < 32:
        problems.append(f"AUTH_SECRET is {len(secret)} characters; it must be at least 32 random characters.")
    base = env.get("AUTH_BASE_URL")
    if base is None or base == "":
        if production:
            problems.append(
                "AUTH_BASE_URL is not set: set it to where the app is reached, for example https://app.example.com "
                "(Google sends people back to <AUTH_BASE_URL>/api/auth/callback/google)."
            )
    else:
        try:
            parts = urlsplit(base)
            if parts.scheme not in ("http", "https") or not parts.netloc:
                raise ValueError(base)
        except ValueError:
            problems.append(f'AUTH_BASE_URL "{base}" is not an http(s) URL such as https://app.example.com.')
    test = env.get("AUTH_TEST_SIGNIN")
    if test is not None and test not in ("", "0", "1"):
        problems.append(f'AUTH_TEST_SIGNIN must be 1 (tests only) or unset; got "{test}".')
    if test == "1" and production:
        problems.append(
            "AUTH_TEST_SIGNIN=1 is not allowed with NODE_ENV=production: it lets anyone sign in as anyone. Unset it."
        )
    if env.get("AUTH_GOOGLE_ISSUER") and production:
        problems.append(
            "AUTH_GOOGLE_ISSUER is for tests (a fake provider in place of Google) and is not allowed with "
            "NODE_ENV=production. Unset it."
        )
    return problems


class _Fail(Exception):
    """A sign-in call that did not work: the status, and Better Auth's ``{"message", "code"}`` body."""

    def __init__(self, status: int, code: str, message: str) -> None:
        super().__init__(message)
        self.status = status
        self.code = code
        self.message = message

    def response(self) -> JSONResponse:
        """The JSON answer."""
        return JSONResponse({"message": self.message, "code": self.code}, status_code=self.status)


def _fail(status: int, code: str, message: str) -> Never:
    raise _Fail(status, code, message)


def _b64(raw: bytes) -> str:
    return base64.urlsafe_b64encode(raw).rstrip(b"=").decode("ascii")


def _user_json(row: sa.Row[*tuple[Any, ...]]) -> dict[str, object]:
    """A user row as the sign-in routes answer it."""
    m = row._mapping
    return {
        "id": m["id"],
        "name": m["name"],
        "email": m["email"],
        "emailVerified": bool(m["email_verified"]),
        "image": m["image"],
        "role": m["role"],
        "createdAt": iso_utc(m["created_at"]),
        "updatedAt": iso_utc(m["updated_at"]),
    }


def _json_type(value: object) -> str:
    """The name zod gives a received value's type."""
    if value is None:
        return "null"
    if isinstance(value, bool):
        return "boolean"
    if isinstance(value, (int, float)):
        return "number"
    return {"str": "string", "list": "array", "dict": "object"}.get(type(value).__name__, "unknown")


def _text(body: dict[str, object], key: str) -> str:
    """``body[key]``, which must be a string."""
    value = body.get(key)
    if not isinstance(value, str):
        what = "undefined" if key not in body else _json_type(value)
        _fail(400, "VALIDATION_ERROR", f"[body.{key}] Invalid input: expected string, received {what}")
    return value


class _Provider:
    """Google, or whatever AUTH_GOOGLE_ISSUER names: its discovery document and keys, fetched once, through Authlib."""

    def __init__(self, issuer: str, client_id: str, client_secret: str) -> None:
        self.issuer = issuer
        self.client_id = client_id
        self.client_secret = client_secret
        self._meta: dict[str, Any] | None = None
        self._jwks: dict[str, Any] | None = None
        self._lock = threading.Lock()

    def client(self, redirect_uri: str) -> Any:
        """An Authlib OAuth2 client for this provider: authorization code, PKCE S256, the secret in the token body."""
        return OAuth2Client(
            client_id=self.client_id,
            client_secret=self.client_secret,
            scope="openid email profile",
            redirect_uri=redirect_uri,
            code_challenge_method="S256",
            token_endpoint_auth_method="client_secret_post",
            timeout=10,
        )

    def _get_json(self, url: str) -> dict[str, Any]:
        with self.client("") as client:
            response = client.request("GET", url, withhold_token=True)
            response.raise_for_status()
            data = response.json()
        if not isinstance(data, dict):
            raise TypeError(f"{url} did not answer a JSON object")
        return data

    def metadata(self) -> dict[str, Any]:
        """The discovery document (``/.well-known/openid-configuration``), whose issuer must be the one configured."""
        with self._lock:
            if self._meta is None:
                meta = self._get_json(f"{self.issuer}/.well-known/openid-configuration")
                if str(meta.get("issuer", "")).rstrip("/") != self.issuer:
                    raise ValueError(f"the provider's discovery document names the issuer {meta.get('issuer')!r}")
                for key in ("authorization_endpoint", "token_endpoint", "jwks_uri"):
                    if not isinstance(meta.get(key), str):
                        raise TypeError(f"the provider's discovery document has no {key}")
                self._meta = meta
            return self._meta

    def jwks(self, refresh: bool = False) -> dict[str, Any]:
        """The provider's signing keys."""
        with self._lock:
            meta = self._meta
        if meta is None:
            meta = self.metadata()
        with self._lock:
            if self._jwks is None or refresh:
                self._jwks = self._get_json(str(meta["jwks_uri"]))
            return self._jwks

    def claims(self, id_token: str, nonce: str, access_token: str | None) -> dict[str, Any]:
        """The ID token's claims, once its signature, issuer, audience, expiry and nonce check out."""
        meta = self.metadata()
        algorithms = [a for a in meta.get("id_token_signing_alg_values_supported", ["RS256"]) if a != "none"]
        registry = JWSRegistry(algorithms=algorithms, strict_check_header=False)
        try:
            decoded = jwt.decode(id_token, KeySet.import_key_set(cast(KeySetSerialization, self.jwks())), registry=registry)
        except JoseError:
            decoded = jwt.decode(id_token, KeySet.import_key_set(cast(KeySetSerialization, self.jwks(refresh=True))), registry=registry)
        params: dict[str, Any] = {"nonce": nonce, "client_id": self.client_id}
        if access_token is not None:
            params["access_token"] = access_token
        claims = CodeIDToken(decoded.claims, decoded.header, {"iss": {"values": [self.issuer, meta["issuer"]]}}, params)
        claims.validate(leeway=120)
        return dict(claims)


def create_login(db: Database, options: LoginOptions, env: Mapping[str, str], workspaces: LoginWorkspaces | None = None) -> Login:
    """Sign-in on the app's database, the session as identify(). Raises StartupError with every problem when it cannot start."""
    problems = login_problems(options, env)
    if problems:
        raise StartupError("sign-in is not set up:\n" + "\n".join(f"- {p}" for p in problems))
    test_signin = env.get("AUTH_TEST_SIGNIN") == "1"
    if test_signin:
        log.warning("AUTH_TEST_SIGNIN=1: anyone can sign in as anyone at /api/auth/test/sign-in. This is for tests only.")
    secret = env.get("AUTH_SECRET") or ""
    if secret == "":
        secret = secrets.token_urlsafe(32)
        log.warning("AUTH_SECRET is not set: using a key that lasts until this process stops, so everyone is signed out on restart.")
    key = secret.encode("utf-8")
    configured_base = (env.get("AUTH_BASE_URL") or "").rstrip("/")
    secure = configured_base.startswith("https://")
    hasher = PasswordHasher()
    google: _Provider | None = None
    if "google" in options.providers:
        issuer = (env.get("AUTH_GOOGLE_ISSUER") or GOOGLE_ISSUER).rstrip("/")
        google = _Provider(issuer, env["GOOGLE_CLIENT_ID"], env["GOOGLE_CLIENT_SECRET"])
    #: Checked when the email is unknown, so an unknown email takes as long to refuse as a wrong password.
    dummy_hash = hasher.hash(secrets.token_urlsafe(16))

    def sign(value: str) -> str:
        return f"{value}.{_b64(hmac.new(key, value.encode('utf-8'), hashlib.sha256).digest())}"

    def unsign(signed: str | None) -> str | None:
        if signed is None or "." not in signed:
            return None
        value = signed.rsplit(".", 1)[0]
        return value if hmac.compare_digest(sign(value), signed) else None

    def base_of(request: Request) -> str:
        return configured_base or str(request.base_url).rstrip("/")

    def check_origin(request: Request) -> None:
        """A browser's POST comes from this app's own pages: another origin, or cookies with no origin, is refused."""
        trusted = urlsplit(base_of(request))
        origin = request.headers.get("origin")
        if origin is None:
            if request.headers.get("cookie"):
                _fail(403, "MISSING_OR_NULL_ORIGIN", "Missing or null Origin")
            return
        given = urlsplit(origin)
        if (given.scheme, given.netloc) != (trusted.scheme, trusted.netloc):
            _fail(403, "INVALID_ORIGIN", "Invalid origin")

    def local_url(request: Request, target: object, what: str) -> str:
        """A callback URL the caller named: a path of this app, or an address on its own origin; else a 403."""
        if target is None or target == "":
            return "/"
        if isinstance(target, str) and target.startswith("/") and not target.startswith("//") and "\\" not in target:
            return target
        if isinstance(target, str):
            given, trusted = urlsplit(target), urlsplit(base_of(request))
            if (given.scheme, given.netloc) == (trusted.scheme, trusted.netloc):
                return target
        return _fail(403, f"INVALID_{what.upper()}", f"Invalid {what}")

    def set_session(response: Response, token: str) -> None:
        response.set_cookie(SESSION_COOKIE, sign(token), max_age=SESSION_DAYS * 86400, path="/", httponly=True, samesite="lax", secure=secure)

    def start_session(conn: Connection, user_id: str, request: Request) -> str:
        """A new session for the user: its token. With workspaces, it opens the person's first workspace."""
        token = secrets.token_urlsafe(32)
        session_id = str(uuid.uuid4())
        stamp = now()
        agent = request.headers.get("user-agent")
        conn.execute(sa.delete(tables.session).where(tables.session.c.expires_at < stamp))
        conn.execute(
            sa.insert(tables.session).values(
                id=session_id,
                token=token,
                user_id=user_id,
                expires_at=stamp + timedelta(days=SESSION_DAYS),
                ip_address=request.client.host if request.client else None,
                user_agent=agent[:512] if agent else None,
            )
        )
        if workspaces is not None:
            workspaces.session_created(conn, user_id, session_id)
        return token

    def found_session(conn: Connection, token: str) -> sa.Row[*tuple[Any, ...]] | None:
        s, u = tables.session.c, tables.user.c
        return conn.execute(
            sa.select(
                s.id.label("session_id"), s.expires_at, s.created_at.label("session_created_at"), s.updated_at.label("session_updated_at"),
                s.ip_address, s.user_agent, u.id, u.name, u.email, u.email_verified, u.image, u.role, u.created_at, u.updated_at,
            )
            .select_from(tables.session.join(tables.user, tables.user.c.id == s.user_id))
            .where(s.token == token, s.expires_at > now())
        ).first()

    def identify(request: Request) -> User | None:
        token = unsign(request.cookies.get(SESSION_COOKIE))
        if token is None:
            return None
        with db.transaction() as conn:
            row = found_session(conn, token)
        if row is None:
            return None
        role = row._mapping["role"]
        if workspaces is None:
            return User(row._mapping["id"], role if role in options.roles else None)
        # With workspaces the role is the one they have in the workspace this session has open (none when they are in none).
        with db.transaction() as conn:
            open_one = workspaces.resolve(conn, row._mapping["id"], row._mapping["session_id"])
        return User(row._mapping["id"], open_one.role if open_one else None, open_one.workspace_id if open_one else None, row._mapping["session_id"])

    def new_user(conn: Connection, *, name: str, email: str, verified: bool, image: str | None) -> str:
        user_id = str(uuid.uuid4())
        conn.execute(
            sa.insert(tables.user).values(id=user_id, name=name, email=email, email_verified=verified, image=image, role=options.default_role)
        )
        return user_id

    def body_of(request: Request) -> dict[str, object]:
        try:
            return request_body(request)
        except HttpError:
            return _fail(400, "VALIDATION_ERROR", "Invalid body")

    routes = APIRouter()

    def app_config() -> JSONResponse:
        """What the sign-in page needs: the providers, and whether test sign-in is on."""
        return JSONResponse({"providers": list(options.providers), "testSignIn": test_signin})

    def get_session(request: Request) -> JSONResponse:
        """The session and its user, or null."""
        token = unsign(request.cookies.get(SESSION_COOKIE))
        if token is None:
            return JSONResponse(None)
        with db.transaction() as conn:
            row = found_session(conn, token)
        if row is None:
            return JSONResponse(None)
        m = row._mapping
        session = {
            "id": m["session_id"],
            "userId": m["id"],
            "expiresAt": iso_utc(m["expires_at"]),
            "createdAt": iso_utc(m["session_created_at"]),
            "updatedAt": iso_utc(m["session_updated_at"]),
            "ipAddress": m["ip_address"],
            "userAgent": m["user_agent"],
        }
        return JSONResponse({"session": session, "user": _user_json(row)})

    def sign_up(request: Request) -> JSONResponse:
        """A new person with an email and a password: signed in at once, with the spec's default role whatever the body says."""
        try:
            check_origin(request)
            if "password" not in options.providers:
                _fail(400, "EMAIL_PASSWORD_DISABLED", "Email and password sign up is not enabled")
            body = body_of(request)
            name, email, password = _text(body, "name"), _text(body, "email"), _text(body, "password")
            email = email.lower()
            if not is_email(email) or len(email) > 320:
                _fail(400, "INVALID_EMAIL", "Invalid email")
            if len(name) > 200:
                _fail(400, "VALIDATION_ERROR", "[body.name] Too big: expected string to have <=200 characters")
            if len(password) < PASSWORD_MIN:
                _fail(400, "PASSWORD_TOO_SHORT", "Password too short")
            if len(password) > PASSWORD_MAX:
                _fail(400, "PASSWORD_TOO_LONG", "Password too long")
            hashed = hasher.hash(password)
            with db.transaction() as conn:
                if conn.execute(sa.select(tables.user.c.id).where(tables.user.c.email == email)).first() is not None:
                    _fail(422, "USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL", "User already exists. Use another email.")
                user_id = new_user(conn, name=name, email=email, verified=False, image=None)
                conn.execute(
                    sa.insert(tables.account).values(id=str(uuid.uuid4()), account_id=user_id, provider_id="credential", user_id=user_id, password=hashed)
                )
                token = start_session(conn, user_id, request)
                row = conn.execute(sa.select(tables.user).where(tables.user.c.id == user_id)).one()
            response = JSONResponse({"token": token, "user": _user_json(row)})
            set_session(response, token)
            return response
        except _Fail as e:
            return e.response()

    def sign_in_email(request: Request) -> JSONResponse:
        """Signs in with an email and a password; an unknown email and a wrong password are refused in the same words."""
        try:
            check_origin(request)
            if "password" not in options.providers:
                _fail(400, "EMAIL_PASSWORD_DISABLED", "Email and password is not enabled")
            body = body_of(request)
            email, password = _text(body, "email"), _text(body, "password")
            email = email.lower()
            if not is_email(email):
                _fail(400, "INVALID_EMAIL", "Invalid email")
            a, u = tables.account.c, tables.user.c
            with db.transaction() as conn:
                found = conn.execute(
                    sa.select(u.id, a.password)
                    .select_from(tables.user.join(tables.account, a.user_id == u.id))
                    .where(u.email == email, a.provider_id == "credential")
                ).first()
            stored = found._mapping["password"] if found is not None else None
            hashed = stored if isinstance(stored, str) else dummy_hash
            try:
                hasher.verify(hashed, password)
                matched = found is not None and isinstance(stored, str)
            except (VerificationError, InvalidHashError):
                matched = False
            if not matched or found is None:
                _fail(401, "INVALID_EMAIL_OR_PASSWORD", "Invalid email or password")
            with db.transaction() as conn:
                token = start_session(conn, found._mapping["id"], request)
                row = conn.execute(sa.select(tables.user).where(u.id == found._mapping["id"])).one()
            response = JSONResponse({"redirect": False, "token": token, "user": _user_json(row)})
            set_session(response, token)
            return response
        except _Fail as e:
            return e.response()

    def sign_out(request: Request) -> JSONResponse:
        """Ends the session the cookie names, and clears the cookie."""
        try:
            check_origin(request)
        except _Fail as e:
            return e.response()
        token = unsign(request.cookies.get(SESSION_COOKIE))
        if token is not None:
            with db.transaction() as conn:
                conn.execute(sa.delete(tables.session).where(tables.session.c.token == token))
        response = JSONResponse({"success": True})
        response.delete_cookie(SESSION_COOKIE, path="/", httponly=True, samesite="lax", secure=secure)
        return response

    def test_sign_in(request: Request) -> JSONResponse:
        """Tests only: signs in as the user the body names, making them when they are new."""
        try:
            check_origin(request)
            body = body_of(request)
            user_id = _text(body, "id")
            role = body.get("role")
            if role is not None and not isinstance(role, str):
                _fail(400, "VALIDATION_ERROR", f"[body.role] Invalid input: expected string, received {_json_type(role)}")
            if not 1 <= len(user_id) <= TEST_ID_LENGTH or not set(user_id) <= TEST_ID_CHARS:
                _fail(400, "BAD_REQUEST", "id must be 1 to 64 letters, digits, dots, dashes or underscores")
            workspace = body.get("workspace")
            if workspace is not None and not isinstance(workspace, str):
                _fail(400, "VALIDATION_ERROR", f"[body.workspace] Invalid input: expected string, received {_json_type(workspace)}")
            if workspace and not (1 <= len(workspace) <= TEST_ID_LENGTH and set(workspace) <= TEST_ID_CHARS):
                _fail(400, "BAD_REQUEST", "workspace must be 1 to 64 letters, digits, dots, dashes or underscores")
            if role not in (None, "") and role not in options.roles:
                _fail(400, "BAD_REQUEST", f"role must be one of: {', '.join(options.roles) or '(no roles)'}")
            stored_role = role or None
            u = tables.user.c
            with db.transaction() as conn:
                if conn.execute(sa.select(u.id).where(u.id == user_id)).first() is None:
                    email = f"{user_id.lower()}@test.invalid"
                    if conn.execute(sa.select(u.id).where(u.email == email)).first() is not None:
                        _fail(409, "BAD_REQUEST", "another test user has this id in other letter case")
                    conn.execute(sa.insert(tables.user).values(id=user_id, name=user_id, email=email, email_verified=True, role=stored_role))
                else:
                    conn.execute(sa.update(tables.user).where(u.id == user_id).values(role=stored_role, updated_at=now()))
                # With workspaces the role is the one the person has in the workspace they are put in.
                open_id = workspace or TEST_WORKSPACE
                if workspaces is not None:
                    workspaces.test_join(conn, user_id, open_id, stored_role)
                token = start_session(conn, user_id, request)
                if workspaces is not None:
                    created = conn.execute(sa.select(tables.session.c.id).where(tables.session.c.token == token)).scalar_one()
                    workspaces.activate(conn, created, open_id)
            answer: dict[str, object] = {"id": user_id, "role": stored_role}
            if workspaces is not None:
                answer["workspaceId"] = open_id
            response = JSONResponse({"user": answer})
            set_session(response, token)
            return response
        except _Fail as e:
            return e.response()

    def sign_in_social(request: Request) -> JSONResponse:
        """Starts Google's sign-in: where to send the browser, with the state stored and bound to this browser by a cookie."""
        try:
            check_origin(request)
            body = body_of(request)
            if google is None or body.get("provider") != "google":
                _fail(404, "PROVIDER_NOT_FOUND", "Provider not found")
            callback = local_url(request, body.get("callbackURL"), "callbackURL")
            error_callback = local_url(request, body.get("errorCallbackURL"), "errorCallbackURL")
            new_user_callback = body.get("newUserCallbackURL")
            new_user = local_url(request, new_user_callback, "newUserCallbackURL") if new_user_callback else None
            try:
                meta = google.metadata()
            except Exception:
                log.exception("sign-in with Google: the provider's discovery document could not be read")
                _fail(502, "PROVIDER_UNAVAILABLE", "The sign-in provider could not be reached")
            state, verifier, nonce = secrets.token_urlsafe(24), secrets.token_urlsafe(48), secrets.token_urlsafe(24)
            redirect_uri = f"{base_of(request)}/api/auth/callback/google"
            client = google.client(redirect_uri)
            try:
                url, _ = client.create_authorization_url(meta["authorization_endpoint"], state=state, code_verifier=verifier, nonce=nonce)
            finally:
                client.close()
            stamp = now()
            with db.transaction() as conn:
                conn.execute(sa.delete(tables.verification).where(tables.verification.c.expires_at < stamp))
                conn.execute(
                    sa.insert(tables.verification).values(
                        id=str(uuid.uuid4()),
                        identifier=f"oauth-state:{state}",
                        value=json.dumps({"callbackURL": callback, "errorCallbackURL": error_callback, "newUserCallbackURL": new_user, "codeVerifier": verifier, "nonce": nonce}),
                        expires_at=stamp + timedelta(minutes=STATE_MINUTES),
                    )
                )
            response = JSONResponse({"url": url, "redirect": True})
            response.set_cookie(STATE_COOKIE, sign(state), max_age=STATE_MINUTES * 60, path="/", httponly=True, samesite="lax", secure=secure)
            return response
        except _Fail as e:
            return e.response()

    def callback_google(request: Request) -> Response:
        """Google's way back: the state checked against the cookie and the stored one, the code exchanged, the person signed in."""
        base = base_of(request)

        def back(target: str, error: str | None = None) -> RedirectResponse:
            url = target if error is None else f"{target}{'&' if '?' in target else '?'}{urlencode({'error': error})}"
            response = RedirectResponse(url, status_code=302)
            response.delete_cookie(STATE_COOKIE, path="/", httponly=True, samesite="lax", secure=secure)
            return response

        state = request.query_params.get("state")
        bound = unsign(request.cookies.get(STATE_COOKIE))
        if google is None or state is None or bound is None or not hmac.compare_digest(bound, state):
            return back("/", "state_mismatch")
        with db.transaction() as conn:
            v = tables.verification.c
            stored = conn.execute(sa.select(v.value, v.expires_at).where(v.identifier == f"oauth-state:{state}")).first()
            conn.execute(sa.delete(tables.verification).where(v.identifier == f"oauth-state:{state}"))
        if stored is None or stored._mapping["expires_at"] < now():
            return back("/", "state_mismatch")
        kept = json.loads(stored._mapping["value"])
        callback, error_callback, new_user_callback = kept["callbackURL"], kept["errorCallbackURL"], kept["newUserCallbackURL"]
        fail = error_callback if error_callback != "/" else callback
        refused = request.query_params.get("error")
        code = request.query_params.get("code")
        if refused is not None or code is None:
            return back(fail, "access_denied" if refused is None else refused[:64])
        client = google.client(f"{base}/api/auth/callback/google")
        try:
            token = client.fetch_token(google.metadata()["token_endpoint"], grant_type="authorization_code", code=code, code_verifier=kept["codeVerifier"])
            claims = google.claims(str(token.get("id_token", "")), kept["nonce"], token.get("access_token"))
        except Exception:
            log.exception("sign-in with Google: the code could not be exchanged")
            return back(fail, "oauth_code_verification_failed")
        finally:
            client.close()
        sub, email = claims.get("sub"), claims.get("email")
        if not isinstance(sub, str) or not isinstance(email, str) or email == "":
            return back(fail, "email_not_found")
        if claims.get("email_verified") is False:
            return back(fail, "email_not_verified")
        email = email.lower()
        name = claims.get("name") if isinstance(claims.get("name"), str) and claims.get("name") else email
        picture = claims.get("picture")
        a, u = tables.account.c, tables.user.c
        with db.transaction() as conn:
            known = conn.execute(sa.select(a.user_id).where(a.provider_id == "google", a.account_id == sub)).first()
            created = False
            if known is not None:
                user_id = known._mapping["user_id"]
            elif conn.execute(sa.select(u.id).where(u.email == email)).first() is not None:
                user_id = None
            else:
                user_id = new_user(conn, name=str(name), email=email, verified=True, image=picture if isinstance(picture, str) else None)
                conn.execute(sa.insert(tables.account).values(id=str(uuid.uuid4()), account_id=sub, provider_id="google", user_id=user_id, scope=str(token.get("scope", "")) or None))
                created = True
            session_token = start_session(conn, user_id, request) if user_id is not None else None
        if session_token is None:
            return back(fail, "account_not_linked")
        response = back(new_user_callback if created and new_user_callback else callback)
        set_session(response, session_token)
        return response

    routes.add_api_route("/api/auth/app-config", app_config, methods=["GET", "HEAD"])
    routes.add_api_route("/api/auth/get-session", get_session, methods=["GET", "HEAD"])
    routes.add_api_route("/api/auth/sign-up/email", sign_up, methods=["POST"])
    routes.add_api_route("/api/auth/sign-in/email", sign_in_email, methods=["POST"])
    routes.add_api_route("/api/auth/sign-out", sign_out, methods=["POST"])
    if test_signin:
        routes.add_api_route("/api/auth/test/sign-in", test_sign_in, methods=["POST"])
    if google is not None:
        routes.add_api_route("/api/auth/sign-in/social", sign_in_social, methods=["POST"])
        routes.add_api_route("/api/auth/callback/google", callback_google, methods=["GET"])
    return Login(router=routes, identify=identify, test_signin=test_signin)

