"""Hand-written tests for Sample's hooks (beforeCreate, beforeUpdate, and the dispose effect).

seeded-codegen wrote this file once and never touches it again; the gate runs it (pytest). The generated tests in
tests/test_app.py only assert what no hook can change (every server-set and defaulted field is treated as hook-settable, because hookSets is absent): pin here what your hooks do.
"""

import datetime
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


def _stamp(days: int) -> str:
    moment = datetime.datetime.now(datetime.UTC) + datetime.timedelta(days=days)
    return moment.strftime("%Y-%m-%dT%H:%M:%S") + "Z"


def _sample(client: TestClient, collected: str = "2026-11-30T14:05:00Z") -> str:
    r = client.post(
        "/samples",
        json={"kind": "blood", "collectedAt": collected, "location": "Freezer 3", "temperature": 4},
    )
    assert r.status_code == 201
    return r.json()["id"]


def test_hooks_loaded(client: TestClient) -> None:
    "Sample: the app starts with its hooks loaded"
    assert client.get("/samples").status_code == 200


def test_collected_in_future_is_refused(client: TestClient) -> None:
    r = client.post(
        "/samples",
        json={"kind": "soil", "collectedAt": _stamp(2), "location": "Shelf 1", "temperature": 4},
    )
    assert r.status_code == 400
    assert "error" in r.json()


def test_collected_moved_after_a_log_entry_is_refused(client: TestClient) -> None:
    sample = _sample(client)
    logged = client.post(
        "/handlings",
        json={"sampleId": sample, "handledBy": "Ann", "handledAt": "2026-11-30T15:05:00Z", "step": "received"},
    )
    assert logged.status_code == 201
    r = client.patch(f"/samples/{sample}", json={"collectedAt": "2026-11-30T16:00:00Z"})
    assert r.status_code == 409


def test_archived_sample_takes_no_changes(client: TestClient) -> None:
    sample = _sample(client)
    assert client.post(f"/samples/{sample}/dispose").status_code == 200
    assert client.post(f"/samples/{sample}/archive").status_code == 200
    assert client.patch(f"/samples/{sample}", json={"location": "Shelf 9"}).status_code == 409


def test_disposed_sample_takes_no_changes(client: TestClient) -> None:
    sample = _sample(client)
    assert client.post(f"/samples/{sample}/dispose").status_code == 200
    assert client.patch(f"/samples/{sample}", json={"location": "Shelf 9"}).status_code == 409
