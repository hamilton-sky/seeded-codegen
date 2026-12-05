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


def _new_sample(client: TestClient) -> str:
    r = client.post(
        "/samples",
        json={"kind": "water", "collectedAt": "2025-03-01T10:00:00Z", "location": "Shelf 3", "temperature": 4},
    )
    assert r.status_code == 201
    return str(r.json()["id"])


def _entry(sample_id: str, handled_at: str) -> dict[str, object]:
    return {"sampleId": sample_id, "handledBy": "Ann", "handledAt": handled_at, "step": "moved"}


def test_hooks_loaded(client: TestClient) -> None:
    "Handling: the app starts with its hooks loaded"
    assert client.get("/handlings").status_code == 200


def test_entry_accepted(client: TestClient) -> None:
    "Handling: an entry after collection is written"
    sample_id = _new_sample(client)
    r = client.post("/handlings", json=_entry(sample_id, "2025-03-02T10:00:00Z"))
    assert r.status_code == 201


def test_entry_before_collection_refused(client: TestClient) -> None:
    "Handling: an entry before the sample was collected is a 409"
    sample_id = _new_sample(client)
    r = client.post("/handlings", json=_entry(sample_id, "2025-02-28T10:00:00Z"))
    assert r.status_code == 409
    assert "error" in r.json()


def test_entry_in_future_refused(client: TestClient) -> None:
    "Handling: an entry in the future is a 400"
    sample_id = _new_sample(client)
    r = client.post("/handlings", json=_entry(sample_id, "2999-01-01T00:00:00Z"))
    assert r.status_code == 400


def test_unknown_sample_refused(client: TestClient) -> None:
    "Handling: an entry for an unknown sample is a 400"
    r = client.post("/handlings", json=_entry("no-such-sample", "2025-03-02T10:00:00Z"))
    assert r.status_code == 400


def test_archived_sample_refuses_entries(client: TestClient) -> None:
    "Handling: an archived sample takes no new entries"
    sample_id = _new_sample(client)
    assert client.post(f"/samples/{sample_id}/dispose").status_code == 200
    assert client.post(f"/samples/{sample_id}/archive").status_code == 200
    r = client.post("/handlings", json=_entry(sample_id, "2025-03-02T10:00:00Z"))
    assert r.status_code == 409
