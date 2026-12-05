"""Hand-written tests for Handling's hooks (beforeCreate).

seeded-codegen wrote this file once and never touches it again; the gate runs it (pytest). The generated tests in
tests/test_app.py only assert what no hook can change (every server-set and defaulted field is treated as hook-settable, because hookSets is absent): pin here what your hooks do.
"""

from collections.abc import Iterator

import pytest
from fastapi.testclient import TestClient

from server.app import create_app
from server.db import open_db


@pytest.fixture(scope="module")
def client() -> Iterator[TestClient]:
    """The app on its own in-memory database."""
    database = open_db(None)
    with TestClient(create_app(database), raise_server_exceptions=False) as test_client:
        yield test_client
    database.close()


def make_sample(client: TestClient) -> str:
    """A collected sample; returns its id."""
    r = client.post(
        "/samples",
        json={"kind": "blood", "collectedAt": "2026-11-30T14:05:00Z", "location": "Freezer 3", "temperature": -80},
    )
    assert r.status_code == 201
    return str(r.json()["id"])


def test_hooks_loaded(client: TestClient) -> None:
    "Handling: the app starts with its hooks loaded"
    assert client.get("/handlings").status_code == 200


def test_entry_before_collection_is_refused(client: TestClient) -> None:
    "Handling: a log entry from before the sample was collected is refused with 409"
    sample_id = make_sample(client)
    r = client.post(
        "/handlings",
        json={"handledBy": "Ann Lee", "handledAt": "2026-11-30T13:00:00Z", "step": "received", "sampleId": sample_id},
    )
    assert r.status_code == 409
    assert "error" in r.json()


def test_entry_in_the_future_is_refused(client: TestClient) -> None:
    "Handling: a log entry in the future is refused with 400"
    sample_id = make_sample(client)
    r = client.post(
        "/handlings",
        json={"handledBy": "Ann Lee", "handledAt": "2999-01-01T00:00:00Z", "step": "received", "sampleId": sample_id},
    )
    assert r.status_code == 400
    assert "error" in r.json()
