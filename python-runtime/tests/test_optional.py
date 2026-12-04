"""
Tests of the runtime's optional files that need nothing a generated app adds (python-runtime/optional/): the permission
rules of auth.py and the scheduler. Run from python-runtime/ like test_runtime.py. The files are loaded from their
folder under the name they have in a generated app, since a generated app is where they are copied to.
"""

import importlib.util
import sys
import threading
import time
from pathlib import Path
from types import ModuleType

import pytest
from starlette.requests import Request

from server.http import HttpError

OPTIONAL = Path(__file__).resolve().parent.parent / "optional"


def load(name: str) -> ModuleType:
    """``optional/<name>.py`` as the module ``server.<name>``, which is what a generated app imports it as."""
    spec = importlib.util.spec_from_file_location(f"server.{name}", OPTIONAL / f"{name}.py")
    assert spec is not None
    assert spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    sys.modules[f"server.{name}"] = module
    spec.loader.exec_module(module)
    return module


auth = load("auth")
scheduler = load("scheduler")


def request_with(headers: dict[str, str]) -> Request:
    """A request carrying these headers."""
    return Request({"type": "http", "headers": [(k.encode(), v.encode()) for k, v in headers.items()]})


def test_header_user_reads_the_id_and_a_known_role() -> None:
    """x-user-id is the id, x-user-role a role of the app; no id is nobody; an unknown role is a 401."""
    assert auth.header_user(request_with({}), ["admin"]) is None
    assert auth.header_user(request_with({"x-user-id": "u1"}), ["admin"]) == auth.User("u1", None)
    assert auth.header_user(request_with({"x-user-id": "u1", "x-user-role": "admin"}), ["admin"]) == auth.User("u1", "admin")
    with pytest.raises(HttpError) as e:
        auth.header_user(request_with({"x-user-id": "u1", "x-user-role": "root"}), ["admin"])
    assert e.value.status == 401


def test_a_rule_lets_in_anyone_users_roles_and_the_owner() -> None:
    """anyone needs no user; user any user; a role name that role; owner the user the row names."""
    nobody, stranger, owner, admin = None, auth.User("u2", None), auth.User("u1", None), auth.User("u3", "admin")
    auth.allow(nobody, ("anyone",))
    auth.allow(stranger, ("user",))
    auth.allow(admin, ("admin",))
    auth.allow(owner, ("owner",), "u1")
    with pytest.raises(HttpError) as e:
        auth.allow(nobody, ("user",))
    assert e.value.status == 401
    for user, rule, row_owner in [(stranger, ("owner",), "u1"), (stranger, ("admin",), None), (owner, ("owner",), None)]:
        with pytest.raises(HttpError) as denied:
            auth.allow(user, rule, row_owner)
        assert denied.value.status == 403


def test_read_scope_is_every_row_or_the_rows_of_the_owner() -> None:
    """A rule that allows the user everything scopes nothing; "owner" alone scopes to their id; neither is a 403."""
    assert auth.read_scope(auth.User("u1", None), ("user",)) is None
    assert auth.read_scope(auth.User("u1", "admin"), ("admin", "owner")) is None
    assert auth.read_scope(auth.User("u1", None), ("admin", "owner")) == "u1"
    with pytest.raises(HttpError) as e:
        auth.read_scope(auth.User("u1", None), ("admin",))
    assert e.value.status == 403
    with pytest.raises(HttpError) as none:
        auth.read_scope(None, ("owner",))
    assert none.value.status == 401


def test_jobs_run_on_their_interval_and_jobs_off_starts_none() -> None:
    """A job runs every interval, one that raises keeps its schedule, and JOBS=off starts nothing."""
    ran = threading.Event()
    calls: list[int] = []

    def run(db: object) -> None:
        calls.append(1)
        if len(calls) >= 2:
            ran.set()
        raise RuntimeError("a job that fails is logged and runs again")

    job = scheduler.Job("every-moment", 0.01, run)
    stop = scheduler.start_jobs(None, (job,), {"JOBS": "off"})
    assert not ran.wait(0.2)
    stop()
    stop = scheduler.start_jobs(None, (job,), {})
    try:
        assert ran.wait(5)
    finally:
        stop()
    # stop() waited for the thread: nothing runs after it, so nothing leaks into a later test's log capture
    assert not [t for t in threading.enumerate() if t.name == "job-every-moment"]
    seen = len(calls)
    time.sleep(0.1)
    assert len(calls) == seen
