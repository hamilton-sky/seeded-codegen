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


def _sample(**extra: object) -> dict[str, object]:
    body: dict[str, object] = {
        "kind": "blood",
        "collectedAt": "2025-01-10T09:00:00Z",
        "location": "Freezer A",
        "temperature": -20,
    }
    body.update(extra)
    return body


def test_hooks_loaded(client: TestClient) -> None:
    "Sample: the app starts with its hooks loaded"
    assert client.get("/samples").status_code == 200


def test_future_collection_refused(client: TestClient) -> None:
    "Sample: a collection time in the future is a 400"
    r = client.post("/samples", json=_sample(collectedAt="2999-01-01T00:00:00Z"))
    assert r.status_code == 400
    assert "error" in r.json()


def test_future_collection_refused_on_edit(client: TestClient) -> None:
    "Sample: editing the collection time into the future is a 400"
    created = client.post("/samples", json=_sample())
    assert created.status_code == 201
    sample_id = str(created.json()["id"])
    r = client.patch(f"/samples/{sample_id}", json={"collectedAt": "2999-01-01T00:00:00Z"})
    assert r.status_code == 400


def test_collection_after_log_refused(client: TestClient) -> None:
    "Sample: moving the collection time after its first log entry is a 409"
    created = client.post("/samples", json=_sample())
    sample_id = str(created.json()["id"])
    h = client.post(
        "/handlings",
        json={"sampleId": sample_id, "handledBy": "Ann", "handledAt": "2025-01-11T09:00:00Z", "step": "received"},
    )
    assert h.status_code == 201
    r = client.patch(f"/samples/{sample_id}", json={"collectedAt": "2025-01-12T09:00:00Z"})
    assert r.status_code == 409


def test_archived_sample_refuses_changes(client: TestClient) -> None:
    "Sample: an archived sample takes no change"
    created = client.post("/samples", json=_sample())
    sample_id = str(created.json()["id"])
    assert client.post(f"/samples/{sample_id}/dispose").status_code == 200
    assert client.post(f"/samples/{sample_id}/archive").status_code == 200
    r = client.patch(f"/samples/{sample_id}", json={"location": "Shelf B"})
    assert r.status_code == 409
