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


def _sample(client: TestClient) -> str:
    r = client.post(
        "/samples",
        json={"kind": "blood", "collectedAt": "2026-11-30T14:05:00Z", "location": "Freezer 1", "temperature": 4},
    )
    assert r.status_code == 201
    sample_id: str = str(r.json()["id"])
    return sample_id


def test_hooks_loaded(client: TestClient) -> None:
    "Handling: the app starts with its hooks loaded"
    assert client.get("/handlings").status_code == 200


def test_handling_for_unknown_sample_is_refused(client: TestClient) -> None:
    r = client.post(
        "/handlings",
        json={"sampleId": "nope", "handledBy": "Ann", "handledAt": "2026-12-01T10:00:00Z", "step": "received"},
    )
    assert r.status_code == 400
    assert "error" in r.json()


def test_handling_before_collection_is_refused(client: TestClient) -> None:
    sample_id = _sample(client)
    r = client.post(
        "/handlings",
        json={"sampleId": sample_id, "handledBy": "Ann", "handledAt": "2026-11-29T10:00:00Z", "step": "received"},
    )
    assert r.status_code == 409
    assert "error" in r.json()


def test_handling_in_future_is_refused(client: TestClient) -> None:
    sample_id = _sample(client)
    r = client.post(
        "/handlings",
        json={"sampleId": sample_id, "handledBy": "Ann", "handledAt": "2999-01-01T00:00:00Z", "step": "received"},
    )
    assert r.status_code == 400
