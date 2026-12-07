"""Hand-written tests for Sample's hooks (beforeCreate, beforeUpdate)."""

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


def _sample(client: TestClient, **over: object) -> dict:
    body = {"kind": "blood", "collectedAt": "2026-01-10T08:00:00Z", "location": "Freezer A", "temperature": -20}
    body.update(over)
    r = client.post("/samples", json=body)
    assert r.status_code == 201, r.text
    return r.json()


def test_hooks_loaded(client: TestClient) -> None:
    "Sample: the app starts with its hooks loaded"
    assert client.get("/samples").status_code == 200


def test_future_collection_refused(client: TestClient) -> None:
    "Sample: a collection time in the future is a 400"
    r = client.post("/samples", json={"kind": "soil", "collectedAt": "2999-01-01T00:00:00Z", "location": "Shelf 1", "temperature": 4})
    assert r.status_code == 400
    assert "error" in r.json()


def test_future_collection_refused_on_patch(client: TestClient) -> None:
    "Sample: moving the collection time into the future is a 400"
    s = _sample(client)
    r = client.patch(f"/samples/{s['id']}", json={"collectedAt": "2999-01-01T00:00:00Z"})
    assert r.status_code == 400


def test_collection_after_log_refused(client: TestClient) -> None:
    "Sample: the collection time can't move after its first log entry"
    s = _sample(client)
    h = client.post("/handlings", json={"sampleId": s["id"], "handledBy": "Ann", "handledAt": "2026-01-11T08:00:00Z", "step": "received"})
    assert h.status_code == 201, h.text
    r = client.patch(f"/samples/{s['id']}", json={"collectedAt": "2026-01-12T08:00:00Z"})
    assert r.status_code == 409


def test_disposed_sample_unchanged(client: TestClient) -> None:
    "Sample: a disposed sample can't be changed"
    s = _sample(client)
    assert client.post(f"/samples/{s['id']}/dispose").status_code == 200
    r = client.patch(f"/samples/{s['id']}", json={"location": "Shelf 9"})
    assert r.status_code == 409
