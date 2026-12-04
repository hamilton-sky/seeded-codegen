"""
A fake OpenID Connect provider for tests: discovery, authorize (approves at once), token (checks the code, the PKCE
verifier and the client's secret), JWKS and userinfo. Only tests start it. It stands in for Google's issuer, as the
TypeScript app's test/support/fake-oidc.ts does (backend-runtime/optional/fake-oidc.ts); copied as is into a generated
Python app (tests/support/fake_oidc.py) only when the spec says ``auth.providers`` with google.
"""

import base64
import hashlib
import json
import secrets
import threading
import time
from dataclasses import dataclass, field
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from typing import Any
from urllib.parse import parse_qs, unquote, urlsplit

from joserfc import jwt
from joserfc.jwk import RSAKey


@dataclass
class FakeUser:
    """Who the next sign-in at the provider is."""

    sub: str
    email: str
    name: str
    email_verified: bool = True


@dataclass
class _Code:
    user: FakeUser
    challenge: str | None
    nonce: str | None
    redirect_uri: str


@dataclass
class FakeOidc:
    """A running provider: where it is, its client, who signs in next, and what it saw."""

    issuer: str
    client_id: str
    client_secret: str
    next_user: FakeUser
    #: Every authorize and token request the provider saw, as the query (or form) it was sent.
    seen_authorize: list[dict[str, list[str]]] = field(default_factory=list)
    seen_token: list[dict[str, list[str]]] = field(default_factory=list)
    _server: ThreadingHTTPServer | None = None

    def close(self) -> None:
        """Stops the provider."""
        if self._server is not None:
            self._server.shutdown()
            self._server.server_close()
            self._server = None


def _first(values: dict[str, list[str]], name: str) -> str | None:
    """The first value of a query or form field, or None."""
    found = values.get(name)
    return found[0] if found else None


def _b64(raw: bytes) -> str:
    return base64.urlsafe_b64encode(raw).rstrip(b"=").decode("ascii")


def start_fake_oidc(client_id: str = "fake-client-id", client_secret: str = "fake-client-secret", port: int = 0) -> FakeOidc:
    """Starts the provider on a loopback port (a free one when ``port`` is 0); ``close()`` stops it."""
    kid = _b64(secrets.token_bytes(6))
    key = RSAKey.generate_key(2048, parameters={"use": "sig", "alg": "RS256", "kid": kid})
    jwk = key.as_dict(private=False)
    codes: dict[str, _Code] = {}
    tokens: dict[str, FakeUser] = {}
    lock = threading.Lock()
    oidc = FakeOidc(
        issuer="",
        client_id=client_id,
        client_secret=client_secret,
        next_user=FakeUser(sub="fake-sub-1", email="ada@example.test", name="Ada Fake"),
    )

    def id_token(user: FakeUser, nonce: str | None) -> str:
        now = int(time.time())
        claims: dict[str, Any] = {
            "iss": oidc.issuer,
            "aud": client_id,
            "sub": user.sub,
            "email": user.email,
            "email_verified": user.email_verified,
            "name": user.name,
            "iat": now,
            "exp": now + 3600,
        }
        if nonce:
            claims["nonce"] = nonce
        return jwt.encode({"alg": "RS256", "typ": "JWT", "kid": kid}, claims, key)

    class Handler(BaseHTTPRequestHandler):
        def log_message(self, format: str, *args: Any) -> None:
            """Silent."""

        def send_json(self, status: int, body: object) -> None:
            raw = json.dumps(body).encode("utf-8")
            self.send_response(status)
            self.send_header("content-type", "application/json")
            self.send_header("cache-control", "no-store")
            self.send_header("content-length", str(len(raw)))
            self.end_headers()
            self.wfile.write(raw)

        def do_GET(self) -> None:
            url = urlsplit(self.path)
            query = parse_qs(url.query)
            if url.path == "/.well-known/openid-configuration":
                self.send_json(
                    200,
                    {
                        "issuer": oidc.issuer,
                        "authorization_endpoint": f"{oidc.issuer}/authorize",
                        "token_endpoint": f"{oidc.issuer}/token",
                        "userinfo_endpoint": f"{oidc.issuer}/userinfo",
                        "jwks_uri": f"{oidc.issuer}/jwks",
                        "response_types_supported": ["code"],
                        "subject_types_supported": ["public"],
                        "id_token_signing_alg_values_supported": ["RS256"],
                        "code_challenge_methods_supported": ["S256"],
                        "token_endpoint_auth_methods_supported": ["client_secret_post", "client_secret_basic"],
                    },
                )
            elif url.path == "/jwks":
                self.send_json(200, {"keys": [jwk]})
            elif url.path == "/authorize":
                with lock:
                    oidc.seen_authorize.append(query)
                    redirect = _first(query, "redirect_uri")
                    if _first(query, "client_id") != client_id or redirect is None:
                        self.send_json(400, {"error": "invalid_client"})
                        return
                    code = _b64(secrets.token_bytes(16))
                    codes[code] = _Code(oidc.next_user, _first(query, "code_challenge"), _first(query, "nonce"), redirect)
                back = urlsplit(redirect)
                extra = f"code={code}" + (f"&state={_first(query, 'state')}" if _first(query, "state") is not None else "")
                location = f"{redirect}{'&' if back.query else '?'}{extra}"
                self.send_response(302)
                self.send_header("location", location)
                self.send_header("content-length", "0")
                self.end_headers()
            elif url.path == "/userinfo":
                with lock:
                    user = tokens.get((self.headers.get("authorization") or "").removeprefix("Bearer "))
                if user is None:
                    self.send_json(401, {"error": "invalid_token"})
                else:
                    self.send_json(200, {"sub": user.sub, "email": user.email, "email_verified": user.email_verified, "name": user.name})
            else:
                self.send_json(404, {"error": "not_found"})

        def do_POST(self) -> None:
            url = urlsplit(self.path)
            if url.path != "/token":
                self.send_json(404, {"error": "not_found"})
                return
            form = parse_qs(self.rfile.read(int(self.headers.get("content-length") or 0)).decode("utf-8"))
            given_id, given_secret = _first(form, "client_id"), _first(form, "client_secret")
            basic = self.headers.get("authorization") or ""
            if basic.startswith("Basic "):
                given_id, _, given_secret = (unquote(p) for p in base64.b64decode(basic[6:]).decode("utf-8").partition(":"))
            with lock:
                oidc.seen_token.append(form)
                if given_id != client_id or given_secret != client_secret:
                    self.send_json(401, {"error": "invalid_client"})
                    return
                entry = codes.pop(_first(form, "code") or "", None)
                if entry is None or _first(form, "grant_type") != "authorization_code":
                    self.send_json(400, {"error": "invalid_grant"})
                    return
                if entry.redirect_uri != _first(form, "redirect_uri"):
                    self.send_json(400, {"error": "invalid_grant", "error_description": "redirect_uri differs"})
                    return
                if entry.challenge is not None:
                    verifier = _first(form, "code_verifier") or ""
                    if _b64(hashlib.sha256(verifier.encode("utf-8")).digest()) != entry.challenge:
                        self.send_json(400, {"error": "invalid_grant", "error_description": "PKCE verifier does not match"})
                        return
                access = _b64(secrets.token_bytes(16))
                tokens[access] = entry.user
            self.send_json(
                200,
                {"access_token": access, "token_type": "Bearer", "expires_in": 3600, "scope": "openid email profile", "id_token": id_token(entry.user, entry.nonce)},
            )

    server = ThreadingHTTPServer(("127.0.0.1", port), Handler)
    server.daemon_threads = True
    oidc.issuer = f"http://127.0.0.1:{server.server_address[1]}"
    oidc._server = server
    threading.Thread(target=server.serve_forever, daemon=True).start()
    return oidc
