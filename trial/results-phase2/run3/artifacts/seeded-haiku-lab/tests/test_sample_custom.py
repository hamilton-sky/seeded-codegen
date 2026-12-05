"""Hand-written tests for Sample's hooks (beforeCreate, beforeUpdate).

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


def _sample(client: TestClient, collected: str = "2026-11-30T14:05:00Z") -> str:
    r = client.post(
        "/samples",
        json={"kind": "soil", "collectedAt": collected, "location": "Shelf A", "temperature": 5},
    )
    assert r.status_code == 201, r.text
    return r.json()["id"]


def test_hooks_loaded(client: TestClient) -> None:
    "Sample: the app starts with its hooks loaded"
    assert client.get("/samples").status_code == 200


def test_collected_in_the_future_is_refused(client: TestClient) -> None:
    r = client.post(
        "/samples",
        json={"kind": "soil", "collectedAt": "2099-01-01T00:00:00Z", "location": "Shelf A", "temperature": 5},
    )
    assert r.status_code == 400
    assert "error" in r.json()


def test_collection_time_cannot_pass_a_handling(client: TestClient) -> None:
    sid = _sample(client)
    r = client.post(
        "/handlings",
        json={"handledBy": "Ben Ross", "handledAt": "2026-12-01T09:00:00Z", "step": "received", "sampleId": sid},
    )
    assert r.status_code == 201, r.text
    r = client.patch(f"/samples/{sid}", json={"collectedAt": "2026-12-02T09:00:00Z"})
    assert r.status_code == 409
    assert "error" in r.json()
    r = client.patch(f"/samples/{sid}", json={"collectedAt": "2026-11-29T00:00:00Z"})
    assert r.status_code == 200, r.text


def test_collection_time_in_the_future_is_refused_on_update(client: TestClient) -> None:
    sid = _sample(client)
    r = client.patch(f"/samples/{sid}", json={"collectedAt": "2099-01-01T00:00:00Z"})
    assert r.status_code == 400
    assert "error" in r.json()


def test_archived_sample_takes_no_change(client: TestClient) -> None:
    sid = _sample(client)
    assert client.post(f"/samples/{sid}/dispose").status_code == 200
    assert client.post(f"/samples/{sid}/archive").status_code == 200
    r = client.patch(f"/samples/{sid}", json={"location": "Shelf B"})
    assert r.status_code == 409
    assert "error" in r.json()
