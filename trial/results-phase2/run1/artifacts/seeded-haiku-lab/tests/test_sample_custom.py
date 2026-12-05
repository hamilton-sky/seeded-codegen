"""Hand-written tests for Sample's hooks (beforeCreate, beforeUpdate).

seeded-codegen wrote this file once and never touches it again; the gate runs it (pytest). The generated tests in
tests/test_app.py only assert what no hook can change (every server-set and defaulted field is treated as hook-settable, because hookSets is absent): pin here what your hooks do.
"""

from collections.abc import Iterator

import pytest
from fastapi.testclient import TestClient

from server.app import create_app
from server.db import open_db

SAMPLE = {"kind": "blood", "collectedAt": "2026-11-30T14:05:00Z", "location": "Freezer 3", "temperature": -80}


@pytest.fixture(scope="module")
def client() -> Iterator[TestClient]:
    """The app on its own in-memory database."""
    database = open_db(None)
    with TestClient(create_app(database), raise_server_exceptions=False) as test_client:
        yield test_client
    database.close()


def test_hooks_loaded(client: TestClient) -> None:
    "Sample: the app starts with its hooks loaded"
    assert client.get("/samples").status_code == 200


def test_collection_in_the_future_is_refused(client: TestClient) -> None:
    "Sample: a collection time in the future is refused with 400"
    r = client.post("/samples", json={**SAMPLE, "collectedAt": "2999-01-01T00:00:00Z"})
    assert r.status_code == 400
    assert "error" in r.json()


def test_disposed_sample_cannot_be_changed(client: TestClient) -> None:
    "Sample: a disposed sample refuses a change with 409"
    created = client.post("/samples", json=SAMPLE)
    assert created.status_code == 201
    sample_id = created.json()["id"]
    assert client.post(f"/samples/{sample_id}/dispose").status_code == 200
    r = client.patch(f"/samples/{sample_id}", json={"location": "Shelf 2"})
    assert r.status_code == 409
    assert "error" in r.json()
