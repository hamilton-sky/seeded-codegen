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


def _sample(client: TestClient, collected: str = "2026-11-30T14:05:00Z") -> str:
    r = client.post(
        "/samples",
        json={"kind": "blood", "collectedAt": collected, "location": "Freezer 3", "temperature": 4},
    )
    assert r.status_code == 201, r.text
    return r.json()["id"]


def _handling(sample_id: str, handled_at: str = "2026-12-01T09:00:00Z", by: str = "Ana Lee") -> dict:
    return {"handledBy": by, "handledAt": handled_at, "step": "received", "sampleId": sample_id}


def _count(client: TestClient, by: str) -> int:
    return len(client.get("/handlings", params={"handledBy": by}).json())


def test_hooks_loaded(client: TestClient) -> None:
    "Handling: the app starts with its hooks loaded"
    assert client.get("/handlings").status_code == 200


def test_handling_after_collection_is_logged(client: TestClient) -> None:
    sid = _sample(client)
    r = client.post("/handlings", json=_handling(sid))
    assert r.status_code == 201, r.text


def test_handling_before_collection_is_refused(client: TestClient) -> None:
    sid = _sample(client)
    by = "Before Tester"
    before = _count(client, by)
    r = client.post("/handlings", json=_handling(sid, "2026-11-29T10:00:00Z", by))
    assert r.status_code == 409
    assert "error" in r.json()
    assert _count(client, by) == before


def test_handling_in_the_future_is_refused(client: TestClient) -> None:
    sid = _sample(client)
    r = client.post("/handlings", json=_handling(sid, "2099-01-01T00:00:00Z"))
    assert r.status_code == 400
    assert "error" in r.json()


def test_handling_of_unknown_sample_is_refused(client: TestClient) -> None:
    r = client.post("/handlings", json=_handling("no-such-sample"))
    assert r.status_code == 400
    assert "error" in r.json()


def test_handling_of_disposed_sample_is_refused(client: TestClient) -> None:
    sid = _sample(client)
    assert client.post(f"/samples/{sid}/dispose").status_code == 200
    r = client.post("/handlings", json=_handling(sid, by="Disposed Tester"))
    assert r.status_code == 409
    assert _count(client, "Disposed Tester") == 0


def test_handling_of_archived_sample_is_refused(client: TestClient) -> None:
    sid = _sample(client)
    assert client.post(f"/samples/{sid}/start").status_code == 200
    assert client.post(f"/samples/{sid}/report").status_code == 200
    assert client.post(f"/samples/{sid}/archive").status_code == 200
    r = client.post("/handlings", json=_handling(sid, by="Archived Tester"))
    assert r.status_code == 409
    assert _count(client, "Archived Tester") == 0
