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
    r = client.post("/samples", json={"kind": "water", "collectedAt": "2026-02-01T10:00:00Z", "location": "Fridge 2", "temperature": 4})
    assert r.status_code == 201, r.text
    return r.json()


def _entry(sample_id: str, handled_at: str) -> dict:
    return {"sampleId": sample_id, "handledBy": "Bo", "handledAt": handled_at, "step": "moved"}


def test_hooks_loaded(client: TestClient) -> None:
    "Handling: the app starts with its hooks loaded"
    assert client.get("/handlings").status_code == 200


def test_entry_accepted(client: TestClient) -> None:
    "Handling: an entry after collection is written"
    s = _sample(client)
    r = client.post("/handlings", json=_entry(s["id"], "2026-02-01T11:00:00Z"))
    assert r.status_code == 201, r.text


def test_before_collection_refused(client: TestClient) -> None:
    "Handling: an entry before the sample was collected is a 409"
    s = _sample(client)
    r = client.post("/handlings", json=_entry(s["id"], "2026-02-01T09:00:00Z"))
    assert r.status_code == 409
    assert "error" in r.json()


def test_future_refused(client: TestClient) -> None:
    "Handling: an entry in the future is a 400"
    s = _sample(client)
    r = client.post("/handlings", json=_entry(s["id"], "2999-01-01T00:00:00Z"))
    assert r.status_code == 400


def test_unknown_sample_refused(client: TestClient) -> None:
    "Handling: an entry for an unknown sample is a 400"
    r = client.post("/handlings", json=_entry("no-such-sample", "2026-02-01T11:00:00Z"))
    assert r.status_code == 400


def test_archived_sample_refused(client: TestClient) -> None:
    "Handling: an archived sample takes no new entries"
    s = _sample(client)
    assert client.post(f"/samples/{s['id']}/archive").status_code == 200
    r = client.post("/handlings", json=_entry(s["id"], "2026-02-01T11:00:00Z"))
    assert r.status_code == 409
