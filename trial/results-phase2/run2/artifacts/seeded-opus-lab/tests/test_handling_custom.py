"""Hand-written tests for Handling's hooks (beforeCreate)."""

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


def _sample(client: TestClient) -> dict:
    r = client.post(
        "/samples",
        json={"kind": "soil", "collectedAt": "2025-03-01T08:00:00Z", "location": "Shelf B", "temperature": 4},
    )
    assert r.status_code == 201, r.text
    return r.json()


def _log(client: TestClient, sample_id: str, at: str):
    return client.post(
        "/handlings",
        json={"sampleId": sample_id, "handledBy": "Bob", "handledAt": at, "step": "moved"},
    )


def test_hooks_loaded(client: TestClient) -> None:
    "Handling: the app starts with its hooks loaded"
    assert client.get("/handlings").status_code == 200


def test_valid_entry(client: TestClient) -> None:
    "Handling: an entry after collection and not in the future is written"
    s = _sample(client)
    assert _log(client, s["id"], "2025-03-02T08:00:00Z").status_code == 201


def test_future_entry_refused(client: TestClient) -> None:
    "Handling: an entry in the future is a 400"
    s = _sample(client)
    r = _log(client, s["id"], "2999-01-01T00:00:00Z")
    assert r.status_code == 400
    assert "error" in r.json()


def test_entry_before_collection_refused(client: TestClient) -> None:
    "Handling: an entry before the sample was collected is a 409"
    s = _sample(client)
    r = _log(client, s["id"], "2025-02-28T08:00:00Z")
    assert r.status_code == 409


def test_unknown_sample_refused(client: TestClient) -> None:
    "Handling: an unknown sample is a 400"
    r = _log(client, "no-such-sample", "2025-03-02T08:00:00Z")
    assert r.status_code == 400


def test_archived_sample_refused(client: TestClient) -> None:
    "Handling: an archived sample takes no log entries"
    s = _sample(client)
    assert client.post(f"/samples/{s['id']}/archive").status_code == 200
    r = _log(client, s["id"], "2025-03-02T08:00:00Z")
    assert r.status_code == 409
