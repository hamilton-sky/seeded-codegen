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


def _body(collected: str) -> dict[str, object]:
    return {"kind": "soil", "collectedAt": collected, "location": "Shelf A", "temperature": 4}


def test_hooks_loaded(client: TestClient) -> None:
    "Sample: the app starts with its hooks loaded"
    assert client.get("/samples").status_code == 200


def test_collected_in_future_is_refused(client: TestClient) -> None:
    r = client.post("/samples", json=_body("2999-01-01T00:00:00Z"))
    assert r.status_code == 400
    assert "error" in r.json()


def test_collected_in_past_is_accepted(client: TestClient) -> None:
    r = client.post("/samples", json=_body("2026-11-30T14:05:00Z"))
    assert r.status_code == 201


def test_update_to_future_collection_is_refused(client: TestClient) -> None:
    sample_id = client.post("/samples", json=_body("2026-11-30T14:05:00Z")).json()["id"]
    r = client.patch(f"/samples/{sample_id}", json={"collectedAt": "2999-01-01T00:00:00Z"})
    assert r.status_code == 400
    assert "error" in r.json()
