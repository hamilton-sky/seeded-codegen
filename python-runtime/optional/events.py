"""
Webhooks: events are queued in the transaction of the write they report (so a write that is undone sends nothing, and
one that commits is never lost) and delivered later, in the background, with retries. Copied as is into a generated
Python app (server/events.py) only when the spec declares webhooks, with server/webhooks.py generated from the spec:
the counterpart of the TypeScript app's src/server/events.ts.
"""

import hashlib
import hmac
import json
import os
import urllib.error
import urllib.request
import uuid
from collections.abc import Mapping
from datetime import UTC, datetime, timedelta
from typing import Any, NamedTuple

import sqlalchemy as sa

from server.db import Database
from server.tables.webhook_outbox import outbox
from server.webhooks import WEBHOOKS

#: Attempts before a delivery is given up as failed.
MAX_ATTEMPTS = 8


def backoff_ms(attempts: int) -> int:
    """The wait before attempt ``attempts + 1`` after ``attempts`` failed ones: 2^n seconds, at most an hour."""
    return min(int(2**attempts) * 1000, 3_600_000)


def _now() -> datetime:
    """The current time in UTC, without the zone (as every stored time is)."""
    return datetime.now(UTC).replace(tzinfo=None)


def enqueue(conn: sa.Connection, event: str, resource: str, row: Mapping[str, Any]) -> None:
    """
    Queues ``event`` ("<Resource>.<event>") about ``row`` (its JSON) for every webhook that listens to it, through the
    write's transaction. The body is fixed now: {id, event, webhook, resource, row, at}.
    """
    at = datetime.now(UTC).isoformat(timespec="milliseconds").replace("+00:00", "Z")
    for hook in WEBHOOKS:
        if event not in hook.events:
            continue
        delivery_id = str(uuid.uuid4())
        payload = json.dumps({"id": delivery_id, "event": event, "webhook": hook.name, "resource": resource, "row": row, "at": at})
        conn.execute(sa.insert(outbox).values(id=delivery_id, webhook=hook.name, event=event, payload=payload))


def sign(body: str, secret: str) -> str:
    """The body's signature with WEBHOOK_SECRET, as sent in x-webhook-signature: ``sha256=<hex HMAC>``."""
    return f"sha256={hmac.new(secret.encode('utf-8'), body.encode('utf-8'), hashlib.sha256).hexdigest()}"


class Delivered(NamedTuple):
    """What one delivery pass did: how many were delivered and how many attempts failed."""

    delivered: int
    failed: int


class _NoRedirect(urllib.request.HTTPRedirectHandler):
    """A redirect is not followed: its status is the answer (and not a 2xx one)."""

    def redirect_request(self, req: Any, fp: Any, code: int, msg: str, headers: Any, newurl: str) -> None:
        return None


def _post(url: str, headers: dict[str, str], body: str, timeout: float) -> str | None:
    """POSTs the body; None when the receiver answered 2xx, else why not."""
    if not url.startswith(("http://", "https://")):
        return "the URL is not an http or https one"
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}), _NoRedirect())
    request = urllib.request.Request(url, data=body.encode("utf-8"), headers=headers, method="POST")
    try:
        with opener.open(request, timeout=timeout) as answer:
            status: int = answer.status
    except urllib.error.HTTPError as e:
        status = e.code
    except (OSError, ValueError) as e:
        return f"could not reach the receiver: {e}"
    return None if 200 <= status <= 299 else f"the receiver answered {status}"


def deliver_webhooks(
    db: Database,
    now: datetime | None = None,
    limit: int = 50,
    timeout: float = 10.0,
    env: Mapping[str, str] | None = None,
) -> Delivered:
    """
    Sends every due pending delivery, oldest first: POST to the URL in the webhook's environment variable, with
    x-webhook-id, x-webhook-event and, when WEBHOOK_SECRET is set, x-webhook-signature. A 2xx answer marks it delivered.
    Anything else (another status, a redirect, a timeout, no URL set) counts an attempt and waits ``backoff_ms``; after
    MAX_ATTEMPTS it is failed. ``now`` is the time to deliver as of (tests pass one), ``env`` the environment (the
    process's when unset).
    """
    as_of = (now or datetime.now(UTC)).replace(tzinfo=None)
    environ: Mapping[str, str] = os.environ if env is None else env
    with db.transaction() as conn:
        due = conn.execute(
            sa.select(outbox)
            .where(outbox.c.status == "pending", outbox.c.next_attempt_at <= as_of)
            .order_by(outbox.c.created_at.asc(), outbox.c.id.asc())
            .limit(limit)
        ).all()
    delivered = 0
    failed = 0
    for d in due:
        hook = next((w for w in WEBHOOKS if w.name == d.webhook), None)
        url = environ.get(hook.url_env) if hook else None
        error: str | None
        if hook is None:
            error = f"no webhook named {d.webhook} any more"
        elif not url:
            error = f"{hook.url_env} is not set"
        else:
            headers = {"content-type": "application/json", "x-webhook-id": d.id, "x-webhook-event": d.event}
            secret = environ.get("WEBHOOK_SECRET")
            if secret:
                headers["x-webhook-signature"] = sign(d.payload, secret)
            error = _post(url, headers, d.payload, timeout)
        attempts = d.attempts + 1
        with db.transaction() as conn:
            if error is None:
                conn.execute(sa.update(outbox).where(outbox.c.id == d.id).values(status="delivered", attempts=attempts, delivered_at=as_of, last_error=None))
                delivered += 1
            else:
                due_at = as_of + timedelta(milliseconds=backoff_ms(attempts))
                status = "failed" if attempts >= MAX_ATTEMPTS else "pending"
                conn.execute(sa.update(outbox).where(outbox.c.id == d.id).values(attempts=attempts, last_error=error, status=status, next_attempt_at=due_at))
                failed += 1
    return Delivered(delivered, failed)
